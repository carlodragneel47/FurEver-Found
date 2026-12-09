// The REST API, mounted at /api.
const express = require('express');
const { apiNotFound, apiErrorHandler } = require('../middleware/errors');

const api = express.Router();

api.use(express.json({ limit: '200kb' }));
api.use(express.urlencoded({ extended: true, limit: '200kb' }));

api.use('/auth', require('./auth.routes'));
api.use('/', require('./public.routes')); // /stats, /rules
api.use('/pets', require('./pets.routes'));
api.use('/match', require('./match.routes'));
api.use('/applications', require('./applications.routes'));
api.use('/notifications', require('./notifications.routes'));
api.use('/messages', require('./messages.routes'));
api.use('/reports', require('./reports.routes'));
api.use('/admin', require('./admin.routes'));

api.use(apiNotFound);
api.use(apiErrorHandler);

module.exports = api;
