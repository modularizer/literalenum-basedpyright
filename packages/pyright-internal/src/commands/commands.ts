/*
 * commands.ts
 * Copyright (c) Microsoft Corporation.
 * Licensed under the MIT license.
 * Author: Eric Traut
 *
 * Command identifier strings.
 */

export const enum Commands {
    createTypeStub = 'literalenum-basedpyright.createtypestub',
    restartServer = 'literalenum-basedpyright.restartserver',
    orderImports = 'literalenum-basedpyright.organizeimports',
    unusedImport = 'literalenum-basedpyright.unusedImport',
    dumpFileDebugInfo = 'literalenum-basedpyright.dumpFileDebugInfo',
    dumpTokens = 'literalenum-basedpyright.dumpTokens',
    dumpNodes = 'literalenum-basedpyright.dumpNodes',
    dumpTypes = 'literalenum-basedpyright.dumpTypes',
    dumpCachedTypes = 'literalenum-basedpyright.dumpCachedTypes',
    dumpCodeFlowGraph = 'literalenum-basedpyright.dumpCodeFlowGraph',
    import = 'literalenum-basedpyright.import',
    writeBaseline = 'literalenum-basedpyright.writeBaseline',
}
