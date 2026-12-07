const express = require('express');
const router = express.Router();
const userController = require('../controllers/userController');
const authMiddleware = require('../middleware/auth');

// Protect user routes
router.use(authMiddleware);

// Dedicated Users endpoints (mounted at /users, /api/users, and /objects/users)
router.get('/', userController.getUsers);
router.post('/invite', userController.inviteUser);
router.post('/:id/resend-invite', userController.resendInvite);
router.put('/:id', userController.updateUser);
router.delete('/:id', userController.deleteUser);

module.exports = router;
