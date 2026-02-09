/*
 * literalEnum.ts
 *
 * Provides special-case logic for LiteralEnum classes.
 *
 * LiteralEnum is a metaclass-based system where class members are
 * plain literal values (str, int, bytes, bool, None). When used as
 * a type annotation, a LiteralEnum class expands to the union of
 * its member literal types:
 *
 *     class HttpMethod(LiteralEnum):
 *         GET = "GET"
 *         POST = "POST"
 *
 *     x: HttpMethod  # equivalent to x: Literal["GET", "POST"]
 *     HttpMethod.GET  # Literal["GET"]
 */

import {
    ConstantNode,
    ExpressionNode,
    NumberNode,
    ParseNodeType,
    StringListNode,
} from '../parser/parseNodes';
import { VariableDeclaration } from './declaration';
import { getEnclosingClass } from './parseTreeUtils';
import { KeywordType } from '../parser/tokenizerTypes';
import { isSingleDunderName, isPrivateName } from './symbolNameUtils';
import { TypeEvaluator, TypeResult } from './typeEvaluatorTypes';
import { lookUpClassMember } from './typeUtils';
import {
    ClassType,
    Type,
    TypeBase,
    combineTypes,
    isClass,
    isClassInstance,
    isInstantiableClass,
} from './types';

// Fully-qualified names of the LiteralEnum base class.
const literalEnumBaseFqns = new Set([
    'literalenum.LiteralEnum',
    'literalenum.literal_enum.LiteralEnum',
    'typing_literalenum.LiteralEnum',
]);

// Fully-qualified names of the LiteralEnumMeta metaclass.
const literalEnumMetaFqns = new Set([
    'literalenum.LiteralEnumMeta',
    'literalenum.literal_enum.LiteralEnumMeta',
    'typing_literalenum.LiteralEnumMeta',
]);

// Check if a class is one of the known LiteralEnum base classes.
export function isLiteralEnumBaseClass(classType: ClassType): boolean {
    return literalEnumBaseFqns.has(classType.shared.fullName);
}

// Check if a class is the LiteralEnumMeta metaclass.
export function isLiteralEnumMetaclass(classType: ClassType): boolean {
    return classType.shared.mro.some(
        (mroClass) => isClass(mroClass) && literalEnumMetaFqns.has(mroClass.shared.fullName)
    );
}

// Represents a literal value extracted from the AST.
interface LiteralMemberValue {
    value: string | number | bigint | boolean;
    builtinName: string; // 'str', 'int', 'bool', 'bytes'
}

// Extract a literal value from an AST expression node.
function extractLiteralFromExpr(expr: ExpressionNode): LiteralMemberValue | 'none' | undefined {
    switch (expr.nodeType) {
        case ParseNodeType.StringList: {
            const strList = expr as StringListNode;
            // Only handle simple string literals (no f-strings).
            if (strList.d.strings.length === 1 && strList.d.strings[0].nodeType === ParseNodeType.String) {
                return { value: strList.d.strings[0].d.value, builtinName: 'str' };
            }
            // Multiple string parts concatenated.
            if (strList.d.strings.length > 0 && strList.d.strings.every(s => s.nodeType === ParseNodeType.String)) {
                const combined = strList.d.strings.map(s => s.nodeType === ParseNodeType.String ? s.d.value : '').join('');
                return { value: combined, builtinName: 'str' };
            }
            return undefined;
        }

        case ParseNodeType.Number: {
            const numNode = expr as NumberNode;
            if (numNode.d.isImaginary) {
                return undefined;
            }
            return { value: numNode.d.value, builtinName: 'int' };
        }

        case ParseNodeType.Constant: {
            const constNode = expr as ConstantNode;
            if (constNode.d.constType === KeywordType.True) {
                return { value: true, builtinName: 'bool' };
            }
            if (constNode.d.constType === KeywordType.False) {
                return { value: false, builtinName: 'bool' };
            }
            if (constNode.d.constType === KeywordType.None) {
                return 'none';
            }
            return undefined;
        }

        default:
            return undefined;
    }
}

// Build a literal type from an extracted value using the evaluator.
function makeLiteralType(
    evaluator: TypeEvaluator,
    errorNode: ExpressionNode,
    extracted: LiteralMemberValue | 'none'
): Type | undefined {
    if (extracted === 'none') {
        return evaluator.getNoneType();
    }

    // Use direct accessors for known builtin types.
    let classType: ClassType | undefined;
    if (extracted.builtinName === 'str') {
        classType = evaluator.getStrClassType();
    }

    // Fall back to getBuiltInType for other types (int, bool, bytes).
    if (!classType) {
        const builtinType = evaluator.getBuiltInType(errorNode, extracted.builtinName);
        if (isInstantiableClass(builtinType)) {
            classType = builtinType;
        }
    }

    if (!classType) {
        return undefined;
    }

    const instanceType = ClassType.cloneAsInstance(classType);
    return ClassType.cloneWithLiteral(instanceType, extracted.value);
}

// Get the literal type for a specific member of a LiteralEnum class.
// Returns the literal type (e.g. Literal["GET"]) if the member is a
// literal value, or undefined if it's not a LiteralEnum member.
export function getTypeOfLiteralEnumMember(
    evaluator: TypeEvaluator,
    classType: ClassType,
    memberName: string,
    isIncomplete: boolean
): TypeResult | undefined {
    if (!ClassType.isLiteralEnumClass(classType)) {
        return undefined;
    }

    // Only handle class-level access (instantiable), not instance access.
    if (!TypeBase.isInstantiable(classType)) {
        return undefined;
    }

    // Skip dunder names and private names.
    if (isSingleDunderName(memberName) || isPrivateName(memberName) || memberName.startsWith('_')) {
        return undefined;
    }

    const memberInfo = lookUpClassMember(classType, memberName);
    if (!memberInfo || !isClass(memberInfo.classType)) {
        return undefined;
    }

    const decls = memberInfo.symbol.getDeclarations();
    if (decls.length < 1) {
        return undefined;
    }

    const primaryDecl = decls[0];
    if (primaryDecl.node.nodeType !== ParseNodeType.Name) {
        return undefined;
    }

    const nameNode = primaryDecl.node;

    // Check if this is an assignment (Name = value).
    if (
        nameNode.parent?.nodeType !== ParseNodeType.Assignment ||
        nameNode.parent.d.leftExpr !== nameNode
    ) {
        return undefined;
    }

    const valueExpr = nameNode.parent.d.rightExpr;

    // Extract the literal value directly from the AST node.
    const extracted = extractLiteralFromExpr(valueExpr);
    if (extracted === undefined) {
        return undefined;
    }

    const literalType = makeLiteralType(evaluator, valueExpr, extracted);
    if (!literalType) {
        return undefined;
    }

    return { type: literalType, isIncomplete };
}

// Build the union type of all literal member values for annotation expansion.
// e.g., HttpMethod → Literal["GET"] | Literal["POST"] | Literal["DELETE"]
export function getLiteralEnumUnionType(
    evaluator: TypeEvaluator,
    classType: ClassType,
    errorNode: ExpressionNode
): Type | undefined {
    if (!ClassType.isLiteralEnumClass(classType)) {
        return undefined;
    }

    const memberTypes: Type[] = [];
    const seenValues = new Set<string>();

    // Walk all members from the symbol table.
    const symbolTable = ClassType.getSymbolTable(classType);
    for (const [name, symbol] of symbolTable) {
        // Skip private/dunder names.
        if (name.startsWith('_') || isSingleDunderName(name)) {
            continue;
        }

        const memberResult = getTypeOfLiteralEnumMember(evaluator, classType, name, false);
        if (memberResult) {
            // Deduplicate by literal value (for aliases).
            const litType = memberResult.type;
            if (isClassInstance(litType) && litType.priv.literalValue !== undefined) {
                const key = `${litType.shared.fullName}:${litType.priv.literalValue}`;
                if (!seenValues.has(key)) {
                    seenValues.add(key);
                    memberTypes.push(litType);
                }
            }
        }
    }

    if (memberTypes.length === 0) {
        return undefined;
    }

    return combineTypes(memberTypes);
}

// Check if a variable declaration is inside a LiteralEnum class.
export function isDeclInLiteralEnumClass(evaluator: TypeEvaluator, decl: VariableDeclaration): boolean {
    const classNode = getEnclosingClass(decl.node, /* stopAtFunction */ true);
    if (!classNode) {
        return false;
    }

    const classInfo = evaluator.getTypeOfClass(classNode);
    if (!classInfo) {
        return false;
    }

    return ClassType.isLiteralEnumClass(classInfo.classType);
}
