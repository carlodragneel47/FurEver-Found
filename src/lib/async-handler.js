// Wraps an async route handler so a thrown error or rejected promise reaches
// Express's error handler instead of crashing the request.
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

module.exports = asyncHandler;
