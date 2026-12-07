// An error with an HTTP status, turned into a JSON response by the API.
class HttpError extends Error {
  constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; }
}

module.exports = HttpError;
