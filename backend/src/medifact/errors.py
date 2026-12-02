class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str, *, retryable: bool = False):
        super().__init__(code)
        self.status = status
        self.code = code
        self.message = message
        self.retryable = retryable


def not_found() -> ApiError:
    return ApiError(404, "NOT_FOUND", "분석 결과를 찾을 수 없거나 보관 시간이 지났습니다.")
