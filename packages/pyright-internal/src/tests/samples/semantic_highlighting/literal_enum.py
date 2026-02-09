from typing_literalenum import LiteralEnum


class HttpMethod(LiteralEnum):
    GET = "GET"
    POST = "POST"

a = HttpMethod.GET
