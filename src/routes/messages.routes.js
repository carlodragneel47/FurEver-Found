// /api/messages: the chat between an applicant and the member who posted the
// pet, one conversation per adoption request (services/messages.js).
const { Router } = require('express');
const asyncHandler = require('../lib/async-handler');
const HttpError = require('../lib/http-error');
const messages = require('../services/messages');
const { logActivity } = require('../services/activity-log');
const { requireAuth } = require('../middleware/auth');

const router = Router();
router.use(requireAuth);
router.use((req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

// GET /api/messages → { conversations, unread }
// unread leaves out people the member ignores or blocked.
router.get('/', asyncHandler(async (req, res) => {
  const conversations = await messages.list(req.user.id);
  res.json({ conversations, unread: conversations.filter((c) => !c.ignored && !c.blocked).reduce((n, c) => n + c.unread, 0) });
}));

// GET /api/messages/unread → { unread, latest } (the count in the top bar)
router.get('/unread', asyncHandler(async (req, res) => {
  res.json(await messages.unread(req.user.id));
}));

const conversationOf = async (req) => {
  const convo = await messages.open(req.params.id, req.user.id);
  if (!convo) throw new HttpError(404, 'This conversation does not exist or is not yours.');
  if (convo.deleted) throw new HttpError(404, 'You deleted this conversation.');
  return convo;
};

// GET /api/messages/:id?after=<message id> → { conversation, messages }
// Also marks the conversation read.
router.get('/:id', asyncHandler(async (req, res) => {
  const after = Math.max(0, Number(req.query.after) || 0);
  res.json(await messages.thread(await conversationOf(req), req.profile, after));
}));

// POST /api/messages/:id { body } → 201 { message }
router.post('/:id', asyncHandler(async (req, res) => {
  const convo = await conversationOf(req);
  const text = typeof req.body.body === 'string' ? req.body.body.trim() : '';
  if (!text) throw new HttpError(400, 'Please write a message');
  if (text.length > messages.MAX_LENGTH) throw new HttpError(400, `Messages can be up to ${messages.MAX_LENGTH} characters`);
  const problem = await messages.cannotSend(convo, req.profile);
  if (problem) throw new HttpError(problem.status, problem.message);
  const message = await messages.send(req, convo, text);
  await logActivity(req, 'message_send', `Application #${convo.app.id}`);
  res.status(201).json({ message: { id: message.id, kind: message.kind, body: message.body, createdAt: message.createdAt, mine: true } });
}));

// PUT /api/messages/:id/relation { kind: 'block' | 'ignore' | 'none' }
// Blocks, ignores, or neither, the other person in this conversation.
router.put('/:id/relation', asyncHandler(async (req, res) => {
  const convo = await conversationOf(req);
  const kind = req.body.kind === 'none' ? null : req.body.kind;
  if (kind !== null && !['block', 'ignore'].includes(kind)) throw new HttpError(400, 'Choose block, ignore or none');
  await messages.setRelation(req.user.id, convo.otherId, kind);
  await logActivity(req, kind ? `member_${kind}` : 'member_unblock', `Application #${convo.app.id}`);
  res.json({ kind });
}));

// DELETE /api/messages/:id → { cancelled: 'withdrawn' | 'rejected' | null }
// Deletes the conversation for this member and cancels the request if it was
// still waiting.
router.delete('/:id', asyncHandler(async (req, res) => {
  const convo = await conversationOf(req);
  const result = await messages.remove(req, convo);
  // Logged as the request change it caused, so open pages refresh.
  const action = result.cancelled === 'withdrawn' ? 'application_withdraw' : result.cancelled === 'rejected' ? 'application_reject' : 'conversation_delete';
  await logActivity(req, action, `Application #${convo.app.id} (conversation deleted)`);
  res.json(result);
}));

module.exports = router;
