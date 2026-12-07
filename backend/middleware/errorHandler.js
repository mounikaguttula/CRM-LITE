const { errorResponse } = require('../utils/response');

const errorHandler = (err, req, res, next) => {
  console.error('🔥 Server Error Stack:', err);

  const statusCode = err.statusCode || err.status || 500;
  const isProduction = process.env.NODE_ENV === 'production';
  const message = (statusCode >= 500 && isProduction)
    ? 'Internal Server Error'
    : (err.message || 'Internal Server Error');
  const errors = (statusCode >= 500 && isProduction) ? null : (err.errors || null);

  return errorResponse(res, message, statusCode, errors);
};

module.exports = errorHandler;
