const errorHandler = (err, req, res, _next) => {
  if (!err.statusCode && !err.code) console.error(err.name, req.method, req.route?.path);
  if (err.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid request body.' });
  if (err.name === 'CastError') return res.status(400).json({ message: 'Invalid request value.' });

  // Mongoose validation error
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((e) => e.message);
    return res.status(400).json({
      success: false,
      message: 'Validation error',
      errors: messages,
    });
  }

  // Mongoose duplicate key error
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue)[0];
    return res.status(409).json({
      success: false,
      message: `${field} already exists.`,
    });
  }

  // Default server error
  return res.status(err.statusCode || 500).json({
    success: false,
    message: err.statusCode && err.statusCode < 500 ? err.message :
      err.statusCode === 503 ? 'Service unavailable. Check provider access, model ID and quota, then retry.' :
      err.statusCode === 502 ? 'The model returned invalid output. Try another model or retry.' : 'Internal server error.',
  });
};

export default errorHandler;
