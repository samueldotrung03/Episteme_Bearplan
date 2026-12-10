class InvalidInput(ValueError):
    """A caller supplied a value the application rules reject."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field
        self.message = message


class PayloadTooLarge(Exception):
    """A request exceeds a stated size limit. HTTP 413, not a format error."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(message)
        self.field = field
        self.message = message


class RevisionConflict(Exception):
    """The profile was saved from a newer revision than the edit started with.

    ``profile`` is the current saved profile, so the client can merge and retry
    without reading again.
    """

    def __init__(self, message: str, profile: object) -> None:
        super().__init__(message)
        self.field = "revision"
        self.message = message
        self.profile = profile


class AnswerNotFound(Exception):
    """No saved answer has the requested id."""

    def __init__(self) -> None:
        self.code = "answer_not_found"
        self.message = "No saved answer with that id."
        super().__init__(self.message)
