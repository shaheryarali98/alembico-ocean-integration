/**
 * middleware/errorHandler.js
 * ─────────────────────────
 * Global Express error-handling middleware.
 * Catches any error thrown or passed via next(err) and
 * returns a consistent JSON response.
 */

function errorHandler(err, _req, res, _next) {
  // Log the error for debugging (visible in the terminal)
  console.error('[ERROR]', err.message || err);

  const statusCode = err.statusCode || 500;
  res.status(statusCode).json({
    error: err.message || 'Internal Server Error',
  });
}

module.exports = errorHandler;
