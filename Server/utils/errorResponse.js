'use strict';

function errorResponse(res, status, message, detail = null) {
  const body = { success: false, error: message };
  if (detail && process.env.NODE_ENV !== 'production') {
    body.detail = detail;
  }
  return res.status(status).json(body);
}

const Errors = {
  badRequest:   (res, msg = 'Bad request',          detail) => errorResponse(res, 400, msg, detail),
  unauthorized: (res, msg = 'Unauthorized')                  => errorResponse(res, 401, msg),
  notFound:     (res, msg = 'Not found')                     => errorResponse(res, 404, msg),
  serverError:  (res, msg = 'Internal server error', detail) => errorResponse(res, 500, msg, detail),
  unavailable:  (res, msg = 'Service unavailable')           => errorResponse(res, 503, msg),
};

module.exports = { errorResponse, Errors };
