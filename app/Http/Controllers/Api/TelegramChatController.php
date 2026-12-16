<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\AuthChallenge;
use App\Models\ChatMessage;
use App\Models\Integration;
use App\Models\KanbanColumn;
use App\Models\OneTimePayment;
use App\Models\OtherPaymentOrder;
use App\Models\User;
use App\Enums\UserRole;
use App\Services\ActivityLogger;
use App\Services\TelegramService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class TelegramChatController extends Controller
{
    /**
     * Get chat messages for a specific integration
     */
    public function getMessages(Request $request, $integrationId): JsonResponse
    {
        $integration = Integration::find($integrationId);
        if (!$integration) {
            return response()->json(['message' => 'Integration not found'], 404);
        }

        // Auto-sync pending updates and recent Telegram history
        try {
            $forceHistory = $request->boolean('force_sync');
            app(TelegramGatewayController::class)->syncUpdatesForIntegration($integration, $forceHistory);
        } catch (\Throwable $e) {
            Log::debug('Telegram Gateway auto-sync skipped: ' . $e->getMessage());
        }

        $query = ChatMessage::where('integration_id', $integration->id)->orderBy('created_at', 'asc');

        if ($request->has('since_id')) {
            $query->where('id', '>', (int) $request->query('since_id'));
        }

        $messages = $query->get()->map(function ($msg) {
            $isEdited = $msg->updated_at && $msg->created_at && $msg->updated_at->diffInSeconds($msg->created_at) > 1;

            $sentAt = $msg->sent_at ?? $msg->created_at;
            $receivedAt = $msg->received_at;
            if (!$receivedAt) {
                $receivedAt = $sentAt;
            } elseif ($msg->sender_type === 'manager' && $sentAt && $receivedAt->diffInMinutes($sentAt) > 60) {
                $receivedAt = $sentAt;
            }

            return [
                'id' => (string) $msg->id,
                'integrationId' => (string) $msg->integration_id,
                'senderType' => $msg->sender_type,
                'senderName' => $msg->sender_name,
                'text' => $msg->text,
                'telegramMessageId' => $msg->telegram_message_id,
                'mediaUrl' => $msg->media_url,
                'mediaType' => $msg->media_type,
                'status' => $msg->status,
                'isEdited' => $isEdited,
                'sentAt' => $sentAt ? $sentAt->toISOString() : null,
                'receivedAt' => $receivedAt ? $receivedAt->toISOString() : null,
                'readAt' => $msg->read_at ? $msg->read_at->toISOString() : null,
                'createdAt' => $msg->created_at ? $msg->created_at->toISOString() : now()->toISOString(),
                'updatedAt' => $msg->updated_at ? $msg->updated_at->toISOString() : now()->toISOString(),
            ];
        });

        $botUsername = TelegramService::getBotUsername();
        $chatUrl = TelegramService::getBloggerChatUrl($integration->id, $integration->blogger_cabinet_token);

        // Find other bloggers represented by this same Telegram admin/contact
        $siblingBloggers = [];
        if (!empty($integration->telegram_username)) {
            $cleanUser = strtolower(ltrim($integration->telegram_username, '@'));
            $siblingBloggers = Integration::where('id', '!=', $integration->id)
                ->whereRaw("LOWER(REPLACE(telegram_username, '@', '')) = ?", [$cleanUser])
                ->get(['id', 'blogger_name', 'platform', 'kanban_stage'])
                ->map(fn($item) => [
                    'id' => (string) $item->id,
                    'bloggerName' => $item->blogger_name,
                    'platform' => $item->platform,
                    'kanbanStage' => $item->kanban_stage,
                ])->values()->all();
        } elseif (!empty($integration->telegram_chat_id)) {
            $siblingBloggers = Integration::where('id', '!=', $integration->id)
                ->where('telegram_chat_id', (string) $integration->telegram_chat_id)
                ->get(['id', 'blogger_name', 'platform', 'kanban_stage'])
                ->map(fn($item) => [
                    'id' => (string) $item->id,
                    'bloggerName' => $item->blogger_name,
                    'platform' => $item->platform,
                    'kanbanStage' => $item->kanban_stage,
                ])->values()->all();
        }

        return response()->json([
            'integration' => [
                'id' => (string) $integration->id,
                'bloggerName' => $integration->blogger_name,
                'telegramUsername' => $integration->telegram_username,
                'telegramChatId' => $integration->telegram_chat_id,
                'chatUrl' => $chatUrl,
            ],
            'botUsername' => $botUsername,
            'siblingBloggers' => $siblingBloggers,
            'messages' => $messages,
        ]);
    }

    /**
     * Redirect to manager Telegram chat (@globalpr_admin)
     */
    public function redirectToTelegram($integrationId)
    {
        return redirect()->away('https://t.me/globalpr_admin');
    }

    /**
     * Send message from CRM manager to the blogger
     */
    public function sendMessage(Request $request, $integrationId): JsonResponse
    {
        $request->validate([
            'text' => 'nullable|string|max:4000',
            'senderName' => 'nullable|string|max:255',
            'file' => 'nullable|file|max:51200',
            'mediaType' => 'nullable|string|max:50',
            'isVoice' => 'nullable',
        ]);

        $integration = Integration::find($integrationId);
        if (!$integration) {
            return response()->json(['message' => 'Integration not found'], 404);
        }

        $text = trim((string)$request->input('text', ''));
        $senderName = $request->input('senderName') ?: 'Super Admin';
        $hasFile = $request->hasFile('file');

        if ($text === '' && !$hasFile) {
            return response()->json([
                'error' => 'Сообщение не может быть пустым. Введите текст или прикрепите файл/голосовое сообщение.',
            ], 422);
        }

        if (empty($integration->telegram_username) && empty($integration->telegram_chat_id)) {
            return response()->json([
                'error' => 'У блогера не указан контакт Telegram. Укажите @username или номер телефона блогера в карточке для отправки сообщения.',
            ], 422);
        }

        // Process file upload if attached
        if ($hasFile) {
            $uploaded = $request->file('file');
            $originalName = $uploaded->getClientOriginalName() ?: 'file';
            $ext = strtolower($uploaded->getClientOriginalExtension());
            $mime = (string) $uploaded->getMimeType();
            $isVoice = $request->boolean('isVoice');

            $mediaType = $request->input('mediaType');
            if ($isVoice) {
                $mediaType = 'voice';
                if (!$ext || !in_array($ext, ['ogg', 'oga', 'webm', 'wav', 'mp3', 'm4a'])) {
                    $ext = 'ogg';
                }
            } elseif (!$mediaType) {
                if (str_starts_with($mime, 'image/')) {
                    $mediaType = 'photo';
                } elseif (str_starts_with($mime, 'audio/')) {
                    $mediaType = 'audio';
                } elseif (str_starts_with($mime, 'video/')) {
                    $mediaType = 'video';
                } else {
                    $mediaType = 'document';
                }
            }

            $storageDir = storage_path('app/public/chat_media');
            if (!file_exists($storageDir)) {
                @mkdir($storageDir, 0775, true);
            }

            $prefix = $mediaType === 'voice' ? 'voice_' : 'chat_';
            $filename = uniqid($prefix) . '_' . time() . '.' . ($ext ?: 'bin');
            $uploaded->storeAs('chat_media', $filename, 'public');

            $mediaUrl = '/storage/chat_media/' . $filename;
            $absolutePath = storage_path('app/public/chat_media/' . $filename);

            if ($text === '') {
                $text = match ($mediaType) {
                    'voice' => '🎤 Голосовое сообщение',
                    'photo' => '📷 Фотография',
                    'video' => '🎥 Видеозапись',
                    default => '📄 ' . $originalName,
                };
            }

            $request->merge([
                'text' => $text,
                'mediaPath' => $absolutePath,
                'mediaUrl' => $mediaUrl,
                'mediaType' => $mediaType,
                'isVoice' => $mediaType === 'voice',
            ]);
        }

        // Send exclusively via Personal MTProto Gateway
        $gatewayController = app(TelegramGatewayController::class);
        $gatewayStatus = $gatewayController->getStatus()->getData(true);

        if (empty($gatewayStatus['isRunning'])) {
            $gatewayController->ensureGatewayRunning();
            $gatewayStatus = $gatewayController->getStatus()->getData(true);
        }

        if (empty($gatewayStatus['isAuthorized'])) {
            $isSuperAdmin = $this->checkSuperAdmin($request);
            $errorMsg = $isSuperAdmin
                ? 'Рабочий Telegram-аккаунт отвязан. Нажмите «Личный Telegram (QR)» в шапке доски и отсканируйте QR-код с телефона для повторного подключения.'
                : 'Рабочий Telegram-аккаунт временно отвязан. Супер-администратор уже оповещён о необходимости сканирования QR-кода. Пожалуйста, подождите или обратитесь к супер-администратору.';
            return response()->json([
                'error' => $errorMsg,
            ], 422);
        }

        $gatewayRes = $gatewayController->send($request, $integrationId);
        $gData = $gatewayRes->getData(true);

        if ($gatewayRes->getStatusCode() === 200) {
            return response()->json([
                'message' => $gData['message'],
                'delivered' => true,
                'hasChatId' => true,
                'sentViaGateway' => true,
            ]);
        }

        return response()->json([
            'error' => $gData['error'] ?? 'Не удалось отправить сообщение через Telegram',
            'details' => $gData['details'] ?? null,
        ], $gatewayRes->getStatusCode() ?: 500);
    }

    /**
     * Update chat settings (e.g. manually set telegram_username or telegram_chat_id)
     */
    public function updateChatSettings(Request $request, $integrationId): JsonResponse
    {
        $integration = Integration::find($integrationId);
        if (!$integration) {
            return response()->json(['message' => 'Integration not found'], 404);
        }

        $request->validate([
            'telegramChatId' => 'nullable|string|max:100',
            'telegramUsername' => 'nullable|string|max:100',
        ]);

        $updates = [];
        if ($request->has('telegramChatId') || array_key_exists('telegramChatId', $request->all())) {
            $updates['telegram_chat_id'] = $request->input('telegramChatId') ?: null;
        }
        $usernameWasProvided = $request->has('telegramUsername') || array_key_exists('telegramUsername', $request->all());
        if ($usernameWasProvided) {
            $rawUser = trim($request->input('telegramUsername') ?? '');
            $parts = preg_split('/[,;\n]+/', $rawUser);
            $cleanedParts = [];
            foreach ($parts as $part) {
                $part = trim($part);
                if ($part === '') continue;
                if (preg_match('#(?:t\.me|telegram\.me)/(?:s/)?([a-zA-Z0-9_]+)#i', $part, $m)) {
                    $part = $m[1];
                }
                $part = ltrim($part, '@');
                if ($part !== '') {
                    $cleanedParts[] = $part;
                }
            }
            $cleanUser = implode(', ', $cleanedParts);
            $updates['telegram_username'] = $cleanUser ?: null;

            $oldTg = $integration->telegram_username ? strtolower(trim(preg_replace('/[@\s]+/', '', $integration->telegram_username))) : '';
            $newTg = !empty($updates['telegram_username']) ? strtolower(trim(preg_replace('/[@\s]+/', '', $updates['telegram_username']))) : '';

            // If unlinked (cleared) or contact changed to another handle
            if ($newTg === '') {
                $updates['telegram_chat_id'] = null;
                $updates['telegram_username'] = null;
                ChatMessage::where('integration_id', $integration->id)->delete();
                Cache::forget('tg_history_sync_' . $integration->id);
            } elseif ($oldTg !== '' && $oldTg !== $newTg) {
                $updates['telegram_chat_id'] = null;
                ChatMessage::where('integration_id', $integration->id)->delete();
                Cache::forget('tg_history_sync_' . $integration->id);
            }
        }

        $integration->update($updates);

        return response()->json([
            'success' => true,
            'telegramChatId' => $integration->telegram_chat_id,
            'telegramUsername' => $integration->telegram_username,
        ]);
    }

    /**
     * Check if current requesting user is Super Admin
     */
    private function checkSuperAdmin(Request $request): bool
    {
        $user = app(\App\Services\AuthService::class)->resolveUserFromRequest($request);
        return $user instanceof User && $user->isSuperAdmin();
    }

    /**
     * Edit message (Super Admin only)
     */
    public function updateMessage(Request $request, $integrationId, $messageId): JsonResponse
    {
        if (!$this->checkSuperAdmin($request)) {
            return response()->json([
                'error' => 'Доступ запрещён. Только супер-администраторы могут редактировать сообщения.'
            ], 403);
        }

        $request->validate([
            'text' => 'required|string|max:4000',
        ]);

        $integration = Integration::findOrFail($integrationId);
        $chatMessage = ChatMessage::where('integration_id', $integration->id)->findOrFail($messageId);
        $newText = trim($request->input('text'));

        // If message has telegram_message_id and was outgoing, edit in Telegram MTProto
        $firstHandle = !empty($integration->telegram_username)
            ? trim((string) (preg_split('/[,;\n]+/', (string) $integration->telegram_username)[0] ?? ''))
            : '';
        $target = $integration->telegram_chat_id ?: $firstHandle;
        if ($target && $chatMessage->telegram_message_id && $chatMessage->sender_type === 'manager') {
            try {
                $gatewayUrl = app(TelegramGatewayController::class)->getGatewayUrl();
                Http::timeout(5)->post("{$gatewayUrl}/edit", [
                    'target' => $target,
                    'messageId' => $chatMessage->telegram_message_id,
                    'text' => $newText,
                ]);
            } catch (\Throwable $e) {
                Log::warning('Telegram gateway edit message failed: ' . $e->getMessage());
            }
        }

        $chatMessage->update(['text' => $newText]);

        return response()->json([
            'success' => true,
            'message' => [
                'id' => (string) $chatMessage->id,
                'integrationId' => (string) $chatMessage->integration_id,
                'senderType' => $chatMessage->sender_type,
                'senderName' => $chatMessage->sender_name,
                'text' => $chatMessage->text,
                'telegramMessageId' => $chatMessage->telegram_message_id,
                'mediaUrl' => $chatMessage->media_url,
                'mediaType' => $chatMessage->media_type,
                'status' => $chatMessage->status,
                'isEdited' => true,
                'sentAt' => ($chatMessage->sent_at ?? $chatMessage->created_at)?->toISOString(),
                'receivedAt' => ($chatMessage->received_at ?? $chatMessage->sent_at ?? $chatMessage->created_at)?->toISOString(),
                'readAt' => $chatMessage->read_at?->toISOString(),
                'createdAt' => $chatMessage->created_at ? $chatMessage->created_at->toISOString() : now()->toISOString(),
                'updatedAt' => $chatMessage->updated_at ? $chatMessage->updated_at->toISOString() : now()->toISOString(),
            ],
        ]);
    }

    /**
     * Delete message (Super Admin only)
     * Mode 1: revoke = false (Удалить только у себя)
     * Mode 2: revoke = true  (Удалить и у себя, и у собеседника)
     */
    public function deleteMessage(Request $request, $integrationId, $messageId): JsonResponse
    {
        if (!$this->checkSuperAdmin($request)) {
            return response()->json([
                'error' => 'Доступ запрещён. Только супер-администраторы могут удалять сообщения.'
            ], 403);
        }

        $integration = Integration::findOrFail($integrationId);
        $chatMessage = ChatMessage::where('integration_id', $integration->id)->findOrFail($messageId);
        $revoke = $request->boolean('revoke', false);

        // Delete in Telegram MTProto if message has telegram_message_id
        $firstHandle = !empty($integration->telegram_username)
            ? trim((string) (preg_split('/[,;\n]+/', (string) $integration->telegram_username)[0] ?? ''))
            : '';
        $target = $integration->telegram_chat_id ?: $firstHandle;
        if ($target && $chatMessage->telegram_message_id) {
            try {
                $gatewayUrl = app(TelegramGatewayController::class)->getGatewayUrl();
                Http::timeout(5)->post("{$gatewayUrl}/delete", [
                    'target' => $target,
                    'messageId' => $chatMessage->telegram_message_id,
                    'revoke' => $revoke,
                ]);
            } catch (\Throwable $e) {
                Log::warning('Telegram gateway delete message failed: ' . $e->getMessage());
            }
        }

        $chatMessage->delete();

        return response()->json([
            'success' => true,
            'messageId' => (string) $messageId,
            'revoke' => $revoke,
        ]);
    }

    /**
     * Telegram Webhook endpoint
     */
    public function handleWebhook(Request $request): JsonResponse
    {
        $update = $request->all();
        Log::info('Telegram Webhook incoming update:', ['update_id' => $update['update_id'] ?? null]);
        try {
            $this->processUpdate($update);
        } catch (\Throwable $e) {
            Log::error('Telegram Webhook processing error: ' . $e->getMessage(), [
                'update_id' => $update['update_id'] ?? null,
                'exception' => $e,
            ]);
        }
        return response()->json(['ok' => true]);
    }

    /**
     * Fallback polling when no Telegram webhook URL is active (local dev, or prod before webhook setup):
     * checks getWebhookInfo() and polls getUpdates ONLY when Telegram confirms webhook url is empty.
     */
    public function syncPrivateAuthUpdatesIfNoWebhook(): ?string
    {
        if (!config('services.telegram.bot_token')) {
            return null;
        }

        $cachedWebhookUrl = Cache::get('tg_webhook_url_check');
        if ($cachedWebhookUrl === null) {
            $info = TelegramService::getWebhookInfo();
            if (empty($info['ok'])) {
                return null;
            }
            $cachedWebhookUrl = (string) ($info['result']['url'] ?? '');
            Cache::put('tg_webhook_url_check', $cachedWebhookUrl, 30);
        }

        if ($cachedWebhookUrl !== '') {
            return $cachedWebhookUrl;
        }

        Cache::lock('tg_getupdates_poll_lock', 5)->get(function () {
            $offset = (int) Cache::get('tg_local_update_offset', 0);

            for ($page = 0; $page < 5; $page++) {
                $res = TelegramService::fetchUpdates($offset, 100);
                if (empty($res['ok']) || empty($res['result']) || !is_array($res['result'])) {
                    break;
                }

                $maxId = $offset - 1;
                foreach ($res['result'] as $update) {
                    $updateId = (int) ($update['update_id'] ?? 0);
                    if ($updateId > $maxId) {
                        $maxId = $updateId;
                    }
                    $msg = $update['message'] ?? null;
                    $chatType = $msg['chat']['type'] ?? '';
                    $text = trim((string) ($msg['text'] ?? ''));
                    if ($chatType === 'private' && preg_match('/^\/start(?:@[A-Za-z0-9_]+)?\s+otp_[a-f0-9]+$/i', $text)) {
                        $this->processUpdate($update);
                    }
                }

                if ($maxId >= $offset) {
                    $offset = $maxId + 1;
                    Cache::put('tg_local_update_offset', $offset, 86400);
                }

                if (count($res['result']) < 100) {
                    break;
                }
            }
        });

        return null;
    }

    /**
     * Backwards-compatible alias for syncPrivateAuthUpdatesIfNoWebhook().
     */
    public function syncLocalPrivateAuthUpdates(): ?string
    {
        return $this->syncPrivateAuthUpdatesIfNoWebhook();
    }

    /**
     * Process a single Telegram Bot API private-chat update from webhook.
     * Strictly ignores group/supergroup/channel messages and bots to prevent group spam.
     */
    public function processUpdate(array $update): void
    {
        if (!empty($update['callback_query']) && is_array($update['callback_query'])) {
            $this->handleCallbackQuery($update['callback_query']);
            return;
        }

        $message = $update['message'] ?? null;
        if (!$message) {
            return;
        }

        $chatType = $message['chat']['type'] ?? '';
        $from = $message['from'] ?? [];
        if ($chatType !== 'private' || !empty($from['is_bot'])) {
            return;
        }

        $chatId = $message['chat']['id'] ?? null;
        if (!$chatId) {
            return;
        }

        $text = trim($message['text'] ?? $message['caption'] ?? '');
        $messageId = $message['message_id'] ?? null;
        $username = $from['username'] ?? null;
        $fromId = isset($from['id']) ? (string) $from['id'] : (string) $chatId;
        $firstName = $from['first_name'] ?? ($username ?: 'Блогер');

        // Intercept staff 1-time OTP activation (/start otp_<token>) before blogger deal logic
        if (preg_match('/^\/start(?:@[A-Za-z0-9_]+)?\s+otp_([a-f0-9]+)$/i', $text, $otpMatch)) {
            $this->handleOtpStartCommand($otpMatch[1], (string) $chatId, $fromId, $username);
            return;
        }

        // Check for media
        $mediaType = null;
        if (!empty($message['photo'])) {
            $mediaType = 'photo';
        } elseif (!empty($message['document'])) {
            $mediaType = 'document';
        } elseif (!empty($message['voice'])) {
            $mediaType = 'voice';
        } elseif (!empty($message['video'])) {
            $mediaType = 'video';
        }

        // Handle receipt photo uploads or pending total amount input in DM by verified Financier / Super Admin
        $staffUser = User::where('telegram_id', $fromId)->first();
        $isFinancierStaff = $staffUser && in_array($staffUser->role?->value, [UserRole::Financier->value, UserRole::SuperAdmin->value], true);
        if (
            $isFinancierStaff &&
            !$mediaType &&
            $text !== '' &&
            !str_starts_with($text, '/') &&
            Cache::has("tg_awaiting_amount:{$fromId}")
        ) {
            $this->handleFinancierAmountInput($staffUser, $text, (string) $chatId, $fromId);
            return;
        }

        $replyMsgId = (string) ($message['reply_to_message']['message_id'] ?? '');
        $isReplyToTrackedPayment = $replyMsgId !== '' && (
            !empty(Cache::get("tg_target_msg:{$chatId}:{$replyMsgId}")) ||
            !empty(Cache::get("tg_order_msg:{$chatId}:{$replyMsgId}"))
        );
        if (
            $isFinancierStaff &&
            (
                in_array($mediaType, ['photo', 'document'], true) ||
                $isReplyToTrackedPayment
            )
        ) {
            $this->handleFinancierReceiptMessage($staffUser, $message, (string) $chatId, $fromId);
            return;
        }

        // Case 1: /start with payload (deeplink connection)
        if (preg_match('/^\/start(?:\s+(.+))?$/i', $text, $matches)) {
            $payload = trim($matches[1] ?? '');

            $integration = null;
            if ($payload) {
                if (preg_match('/^deal_(\d+)$/i', $payload, $m)) {
                    $integration = Integration::find((int) $m[1]);
                } elseif (preg_match('/^token_(.+)$/i', $payload, $m)) {
                    $integration = Integration::where('blogger_cabinet_token', $m[1])->first();
                } elseif (is_numeric($payload)) {
                    $integration = Integration::find((int) $payload);
                } else {
                    $integration = Integration::where('blogger_cabinet_token', $payload)->first();
                }
            }

            // Fallback: match by username if no payload
            if (!$integration && $username) {
                $cleanUser = strtolower(ltrim($username, '@'));
                $integration = Integration::whereRaw("LOWER(REPLACE(telegram_username, '@', '')) = ?", [$cleanUser])
                    ->orderBy('id', 'desc')
                    ->first();
            }

            if ($integration) {
                $integration->telegram_chat_id = (string) $chatId;
                if ($username && empty($integration->telegram_username)) {
                    $integration->telegram_username = '@' . $username;
                }
                $integration->save();

                // Save system message
                $now = now();
                ChatMessage::create([
                    'integration_id' => $integration->id,
                    'sender_type' => 'system',
                    'sender_name' => 'Telegram Bot',
                    'text' => "Блогер {$firstName} (@{$username}) подключился к диалогу в Telegram (Chat ID: {$chatId})",
                    'status' => 'delivered',
                    'sent_at' => $now,
                    'received_at' => $now,
                ]);

                // Send confirmation to the blogger
                $welcome = "Здравствуйте, <b>" . htmlspecialchars($integration->blogger_name, ENT_QUOTES, 'UTF-8') . "</b>! 👋\n\n"
                    . "Диалог с вашей рабочей группой и менеджером открыт.\n"
                    . "Вы можете писать сюда любые вопросы, материалы, ссылки и согласования по рекламным интеграциям.";
                TelegramService::sendMessage($chatId, $welcome);

                return;
            } else {
                TelegramService::sendMessage($chatId, "Здравствуйте, {$firstName}! 👋 Для привязки диалога к рекламной интеграции, пожалуйста, перейдите по персональной ссылке от вашего менеджера.");
                return;
            }
        }

        // Case 2: Regular message from blogger
        // Find integration by chat_id
        $integration = Integration::where('telegram_chat_id', (string) $chatId)
            ->orderBy('id', 'desc')
            ->first();

        // If not found, try matching by username
        if (!$integration && $username) {
            $cleanUser = strtolower(ltrim($username, '@'));
            $integration = Integration::whereRaw("LOWER(REPLACE(telegram_username, '@', '')) = ?", [$cleanUser])
                ->orderBy('id', 'desc')
                ->first();

            if ($integration) {
                $integration->telegram_chat_id = (string) $chatId;
                $integration->save();
            }
        }

        if ($integration) {
            $msgContent = $text;
            if (empty($msgContent)) {
                $msgContent = $mediaType ? "[Вложение: {$mediaType}]" : "—";
            }

            $date = $message['date'] ?? null;
            $sentAt = $date ? \Illuminate\Support\Carbon::createFromTimestamp($date) : now();
            $receivedAt = now();

            ChatMessage::create([
                'integration_id' => $integration->id,
                'sender_type' => 'blogger',
                'sender_name' => $firstName,
                'text' => $msgContent,
                'telegram_message_id' => $messageId,
                'media_type' => $mediaType,
                'status' => 'delivered',
                'sent_at' => $sentAt,
                'received_at' => $receivedAt,
            ]);
        } else {
            TelegramService::sendMessage($chatId, "Здравствуйте! Чтобы связать переписку с вашей карточкой блогера, откройте персональную ссылку от менеджера.");
        }
    }

    /**
     * Get webhook setup status
     */
    public function getWebhookStatus(): JsonResponse
    {
        $info = TelegramService::getWebhookInfo();
        $botUsername = TelegramService::getBotUsername();
        return response()->json([
            'info' => $info,
            'botUsername' => $botUsername,
            'expectedUrl' => url('/api/telegram/webhook'),
        ]);
    }

    /**
     * Setup webhook in Telegram
     */
    public function setupWebhook(Request $request): JsonResponse
    {
        $explicitUrl = $request->input('url');
        $webhookUrl = TelegramService::resolveExpectedWebhookUrl(
            is_string($explicitUrl) ? $explicitUrl : null,
            $request->getSchemeAndHttpHost()
        ) ?: (rtrim((string) config('app.url'), '/') . '/api/telegram/webhook');

        // Ensure https in non-local environments
        if (str_starts_with($webhookUrl, 'http://') && !app()->environment('local')) {
            $webhookUrl = 'https://' . substr($webhookUrl, 7);
        }

        $res = TelegramService::setWebhook($webhookUrl);
        return response()->json([
            'result' => $res,
            'webhookUrl' => $webhookUrl,
        ]);
    }

    /**
     * Handle /start otp_<token> in private chat: verify username matches DB user, bind telegram_id, and send 4-digit OTP code.
     */
    protected function handleOtpStartCommand(string $token, string $chatId, string $fromId, ?string $fromUsername): void
    {
        $challenge = AuthChallenge::with('user')
            ->where('token', $token)
            ->where('type', 'telegram_otp')
            ->first();

        if (!$challenge || !$challenge->isPending() || !$challenge->user instanceof User) {
            TelegramService::sendMessage(
                $chatId,
                "⏳ Срок действия запроса истёк или код уже использован. Вернитесь на сайт и запросите код заново."
            );
            return;
        }

        $user = $challenge->user;
        $expectedHandle = ltrim(mb_strtolower((string) $user->telegram_username), '@');
        $actualHandle = ltrim(mb_strtolower((string) $fromUsername), '@');

        if ($expectedHandle === '' || $actualHandle === '' || $expectedHandle !== $actualHandle) {
            $safeExpected = htmlspecialchars((string) $user->telegram_username, ENT_QUOTES, 'UTF-8');
            $safeActual = $actualHandle !== '' ? '@' . htmlspecialchars($actualHandle, ENT_QUOTES, 'UTF-8') : 'не задан';
            TelegramService::sendMessage(
                $chatId,
                "⛔ Этот запрос на вход предназначен для сотрудника <b>{$safeExpected}</b>.\n"
                . "Ваш текущий Telegram username: {$safeActual}."
            );
            return;
        }

        $existingOwner = User::where('telegram_id', $fromId)
            ->where('id', '!=', $user->id)
            ->first();

        if ($existingOwner) {
            $safeOwner = htmlspecialchars((string) $existingOwner->name, ENT_QUOTES, 'UTF-8');
            TelegramService::sendMessage(
                $chatId,
                "⚠️ Этот Telegram аккаунт уже привязан к другому сотруднику ({$safeOwner}). Обратитесь к администратору."
            );
            return;
        }

        $code = Cache::pull("tg_otp_plain:{$challenge->token}");
        if (empty($code)) {
            $code = str_pad((string) random_int(0, 9999), 4, '0', STR_PAD_LEFT);
            $challenge->code_hash = hash('sha256', $code);
        }

        $sent = TelegramService::sendMessage(
            $chatId,
            "🔐 <b>Ваш одноразовый код для входа в Tezi.uz:</b>\n\n"
            . "👉 <code>{$code}</code>\n\n"
            . "Сотрудник: <b>" . htmlspecialchars($user->name, ENT_QUOTES, 'UTF-8') . "</b>\n"
            . "Введите этот 4-значный код на сайте. Код действителен 5 минут."
        );

        if (!$sent) {
            Cache::put("tg_otp_plain:{$challenge->token}", $code, now()->addMinutes(5));
            Log::warning("Failed to send Telegram OTP code to chat {$chatId} for user #{$user->id}");
            return;
        }

        $user->forceFill([
            'telegram_id' => $fromId,
            'telegram_username' => '@' . $actualHandle,
        ])->save();

        $challenge->telegram_id = $fromId;
        $challenge->telegram_username = '@' . $actualHandle;
        $challenge->save();
    }

    /**
     * Handle inline keyboard callbacks from bot DMs (e.g. financier marking payment orders paid/rejected).
     */
    protected function handleCallbackQuery(array $callbackQuery): void
    {
        $callbackId = (string) ($callbackQuery['id'] ?? '');
        $data = trim((string) ($callbackQuery['data'] ?? ''));
        $fromId = isset($callbackQuery['from']['id']) ? (string) $callbackQuery['from']['id'] : '';
        $message = $callbackQuery['message'] ?? [];
        $chatId = isset($message['chat']['id']) ? (string) $message['chat']['id'] : $fromId;
        $messageId = $message['message_id'] ?? null;
        $chatType = $message['chat']['type'] ?? 'private';

        if ($callbackId === '' || $data === '' || $fromId === '' || $chatType !== 'private') {
            if ($callbackId !== '') {
                TelegramService::answerCallbackQuery($callbackId);
            }
            return;
        }

        $actor = User::where('telegram_id', $fromId)->first();
        if (!$actor || !in_array($actor->role?->value, [UserRole::Financier->value, UserRole::SuperAdmin->value], true)) {
            TelegramService::answerCallbackQuery(
                $callbackId,
                '⛔ Действие доступно только верифицированному финансисту.',
                true
            );
            return;
        }

        $actorName = $actor->name ?: $actor->email;

        if (preg_match('/^op_amt:(\d+)$/', $data, $m)) {
            $orderId = (int) $m[1];
            $order = OtherPaymentOrder::with('project')->find($orderId);
            if (!$order) {
                TelegramService::answerCallbackQuery($callbackId, 'Заказ не найден.', true);
                return;
            }
            if (in_array($order->status, ['paid', 'rejected'], true)) {
                TelegramService::answerCallbackQuery($callbackId, "Заказ #OP-{$order->id} уже закрыт ({$order->status}).", true);
                return;
            }

            Cache::put("tg_awaiting_amount:{$fromId}", [
                'type' => 'order',
                'id' => $order->id,
                'chat_id' => (string) $chatId,
                'updated_at' => now()->timestamp,
            ], now()->addMinutes(15));

            TelegramService::answerCallbackQuery($callbackId, "Введите итоговую сумму в чате");
            TelegramService::sendMessage(
                $chatId,
                "✏️ <b>Изменение суммы для заказа #OP-{$order->id}</b>\n"
                . "💰 Текущая сумма: <b>" . number_format((float) $order->amount, 0, '.', ' ') . " UZS</b>\n\n"
                . "Отправьте следующим сообщением <b>новую итоговую сумму</b> в UZS (например, с учётом комиссии банка: <code>" . (int) round((float) $order->amount + 10000) . "</code>):"
            );
            return;
        }

        if (preg_match('/^int_amt:(\d+)$/', $data, $m)) {
            $intId = (int) $m[1];
            $integration = Integration::with('project')->find($intId);
            if (!$integration) {
                TelegramService::answerCallbackQuery($callbackId, 'Интеграция не найдена.', true);
                return;
            }
            if (!KanbanColumn::isPaymentReadyStage($integration->kanban_stage)) {
                TelegramService::answerCallbackQuery($callbackId, "Карточка #INT-{$integration->id} перемещена из колонки к оплате.", true);
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                TelegramService::clearTargetNotificationKeyboards('integration', (int) $integration->id);
                return;
            }

            $cachedAmount = (float) Cache::get("tg_int_amount:{$integration->id}", 0);
            $currentAmount = $cachedAmount > 0 ? $cachedAmount : TelegramService::getIntegrationAmountDue($integration);
            $currency = strtoupper((string) ($integration->currency ?: 'UZS'));

            Cache::put("tg_awaiting_amount:{$fromId}", [
                'type' => 'integration',
                'id' => $integration->id,
                'chat_id' => (string) $chatId,
                'updated_at' => now()->timestamp,
            ], now()->addMinutes(15));

            TelegramService::answerCallbackQuery($callbackId, "Введите итоговую сумму в чате");
            TelegramService::sendMessage(
                $chatId,
                "✏️ <b>Изменение суммы для интеграции #INT-{$integration->id}</b> (" . TelegramService::escape((string) $integration->blogger_name) . ")\n"
                . "💰 Текущая сумма: <b>" . number_format($currentAmount, 0, '.', ' ') . " {$currency}</b>\n\n"
                . "Отправьте следующим сообщением <b>новую итоговую сумму</b> (например, с учётом комиссии банка: <code>" . (int) round($currentAmount + 10000) . "</code>):"
            );
            return;
        }

        if (preg_match('/^op_(paid|reject):(\d+)$/', $data, $m)) {
            $action = $m[1];
            $orderId = (int) $m[2];
            $order = OtherPaymentOrder::with('project')->find($orderId);
            if (!$order) {
                TelegramService::answerCallbackQuery($callbackId, 'Заказ не найден.', true);
                return;
            }

            if (in_array($order->status, ['paid', 'rejected'], true)) {
                TelegramService::answerCallbackQuery($callbackId, "Заказ #OP-{$order->id} уже обработан ({$order->status}).");
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                return;
            }

            if ($action === 'paid') {
                if (empty($order->receipt)) {
                    TelegramService::answerCallbackQuery(
                        $callbackId,
                        "⛔ Нельзя отметить «Оплачено» без фото чека!\n\nОтправьте фото чека в этот чат следующим сообщением — после этого кнопка сработает.",
                        true
                    );

                    Cache::put("tg_awaiting_receipt:{$fromId}", [
                        'type' => 'order',
                        'id' => $order->id,
                        'order_id' => $order->id,
                        'chat_id' => (string) $chatId,
                        'updated_at' => now()->timestamp,
                    ], now()->addMinutes(30));

                    $hintDebounceKey = "tg_receipt_hint:{$fromId}:order:{$order->id}";
                    if (!Cache::has($hintDebounceKey)) {
                        Cache::put($hintDebounceKey, true, 5);
                        TelegramService::sendMessage(
                            $chatId,
                            "📷 Отправьте <b>фото чека</b> для заказа <b>#OP-{$order->id}</b>:\n"
                            . "👤 <b>Кому:</b> " . TelegramService::escape((string) $order->recipient) . "\n"
                            . "💳 <b>На карту / реквизиты:</b> " . TelegramService::formatCardForTelegram((string) $order->card_or_requisites) . "\n"
                            . "💰 <b>Сумма:</b> " . number_format((float) $order->amount, 0, '.', ' ') . " UZS\n"
                            . "🎯 <b>Цель:</b> " . TelegramService::escape((string) $order->purpose) . "\n\n"
                            . "После отправки фото нажмите <b>«✅ Оплачено»</b>."
                        );
                    }
                    return;
                }

                $result = OtherPaymentOrderController::completePaidOrder($order, (string) $order->receipt, $actorName, [
                    'projectId' => $order->project_id,
                    'createExpenseReport' => true,
                    'lang' => 'ru',
                    'notify' => true,
                ]);
                $paidOrder = $result['order'];
                Cache::forget("tg_awaiting_receipt:{$fromId}");

                TelegramService::answerCallbackQuery(
                    $callbackId,
                    "✅ Заказ #OP-{$paidOrder->id} оплачен и добавлен в «Прочие расходы»!"
                );
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                TelegramService::clearOrderNotificationKeyboards((int) $paidOrder->id);

                ActivityLogger::report('OTHER_PAYMENT_ORDER_PAID_BOT', "Финансист {$actorName} отметил заказ #OP-{$paidOrder->id} оплаченным через бота с чеком", [
                    'order_id' => $paidOrder->id,
                    'report_id' => $paidOrder->report_id,
                    'actor' => $actorName,
                ]);
            } else {
                $order->update([
                    'status' => 'rejected',
                ]);
                TelegramService::answerCallbackQuery($callbackId, "❌ Заказ #OP-{$order->id} отклонён.");
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                TelegramService::clearOrderNotificationKeyboards((int) $order->id);
                TelegramService::sendMessage(
                    $chatId,
                    "❌ Заказ <b>#OP-{$order->id}</b> (" . TelegramService::escape((string) $order->recipient) . ") отклонён (" . TelegramService::escape($actorName) . ")."
                );
                ActivityLogger::report('OTHER_PAYMENT_ORDER_REJECTED_BOT', "Финансист {$actorName} отклонил заказ #OP-{$order->id} через бота", [
                    'order_id' => $order->id,
                    'actor' => $actorName,
                ]);
                TelegramService::notifyOrderCreatorStatus($order, 'rejected');
            }
            return;
        }

        if (preg_match('/^int_paid:(\d+)$/', $data, $m)) {
            $intId = (int) $m[1];
            $integration = Integration::with('project')->find($intId);
            if (!$integration) {
                TelegramService::answerCallbackQuery($callbackId, 'Интеграция не найдена.', true);
                return;
            }

            $amountDue = TelegramService::getIntegrationAmountDue($integration);
            $isAlreadyFullyPaid = ($integration->kanban_stage === 'paid_in_progress' || $integration->status === 'completed')
                && ((float) ($integration->total_amount ?? 0) <= (float) ($integration->paid_amount ?? 0));
            if ($isAlreadyFullyPaid) {
                TelegramService::answerCallbackQuery($callbackId, "Интеграция #INT-{$integration->id} уже оплачена.");
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                TelegramService::clearTargetNotificationKeyboards('integration', (int) $integration->id);
                return;
            }

            if (!KanbanColumn::isPaymentReadyStage($integration->kanban_stage)) {
                TelegramService::answerCallbackQuery($callbackId, "Карточка #INT-{$integration->id} больше не находится в колонке к оплате.", true);
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                TelegramService::clearTargetNotificationKeyboards('integration', (int) $integration->id);
                return;
            }

            if ($amountDue <= 0) {
                TelegramService::answerCallbackQuery(
                    $callbackId,
                    "У интеграции #INT-{$integration->id} не указана сумма оплаты. Задайте бюджет сделки в системе.",
                    true
                );
                return;
            }

            $cachedReceipt = Cache::get("tg_int_receipt:{$integration->id}");
            $receipt = is_string($cachedReceipt)
                ? OtherPaymentOrderController::normalizeImageReceipt($cachedReceipt)
                : null;

            if (!$receipt) {
                TelegramService::answerCallbackQuery(
                    $callbackId,
                    "⛔ Нельзя отметить «Оплачено» без фото чека!\n\nОтправьте фото чека в этот чат следующим сообщением — после этого кнопка сработает.",
                    true
                );

                Cache::put("tg_awaiting_receipt:{$fromId}", [
                    'type' => 'integration',
                    'id' => $integration->id,
                    'chat_id' => (string) $chatId,
                    'updated_at' => now()->timestamp,
                ], now()->addMinutes(30));

                $hintDebounceKey = "tg_receipt_hint:{$fromId}:int:{$integration->id}";
                if (!Cache::has($hintDebounceKey)) {
                    Cache::put($hintDebounceKey, true, 5);
                    $reqs = $this->resolveIntegrationRequisites($integration);
                    $recipient = TelegramService::escape((string) ($reqs['recipientName'] ?? $reqs['fullName'] ?? $integration->blogger_name ?? '—'));
                    $cardFormatted = TelegramService::formatCardForTelegram((string) ($reqs['cardNumberOrIban'] ?? '—'));
                    $currency = strtoupper((string) ($integration->currency ?: 'UZS'));
                    $purpose = TelegramService::escape(TelegramService::buildIntegrationPaymentPurpose($integration));
                    $cachedAmt = (float) Cache::get("tg_int_amount:{$integration->id}", 0);
                    $displayAmt = $cachedAmt > 0 ? $cachedAmt : $amountDue;

                    TelegramService::sendMessage(
                        $chatId,
                        "📷 Отправьте <b>фото чека</b> для интеграции <b>#INT-{$integration->id}</b>:\n"
                        . "👤 <b>Кому:</b> {$recipient}\n"
                        . "💳 <b>На карту / счёт:</b> {$cardFormatted}\n"
                        . "💰 <b>Сумма:</b> " . number_format($displayAmt, 0, '.', ' ') . " {$currency}\n"
                        . "🎯 <b>Цель:</b> {$purpose}\n"
                        . TelegramService::formatIntegrationCommentsForTelegram($integration)
                        . "\n"
                        . "После отправки фото нажмите <b>«✅ Оплачено»</b>."
                    );
                }
                return;
            }

            $cachedAmt = (float) Cache::get("tg_int_amount:{$integration->id}", 0);
            $result = IntegrationController::completePaidIntegration($integration, $receipt, $actorName, [
                'amount' => $cachedAmt > 0 ? $cachedAmt : null,
                'lang' => 'ru',
            ]);
            if (!empty($result['alreadyPaid'])) {
                TelegramService::answerCallbackQuery($callbackId, "Интеграция #INT-{$integration->id} уже была оплачена.");
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                TelegramService::clearTargetNotificationKeyboards('integration', (int) $integration->id);
                return;
            }
            Cache::forget("tg_int_receipt:{$integration->id}");
            Cache::forget("tg_int_amount:{$integration->id}");
            Cache::forget("tg_int_commission:{$integration->id}");
            Cache::forget("tg_awaiting_receipt:{$fromId}");

            TelegramService::answerCallbackQuery(
                $callbackId,
                "✅ Интеграция #INT-{$integration->id} оплачена и проведена в отчёт!"
            );
            if ($chatId && $messageId) {
                TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
            }
            TelegramService::clearTargetNotificationKeyboards('integration', (int) $integration->id);

            ActivityLogger::report('INTEGRATION_PAID_BOT', "Финансист {$actorName} отметил интеграцию #INT-{$integration->id} оплаченной через бота с чеком", [
                'integration_id' => $integration->id,
                'report_id' => $result['report']->id,
                'actor' => $actorName,
            ]);
            return;
        }

        if (preg_match('/^attach_rcpt:(?:(order|int):)?(\d+):([A-Za-z0-9_-]+)$/', $data, $m)) {
            $targetType = $m[1] !== '' ? $m[1] : 'order';
            $targetId = (int) $m[2];
            $photoToken = $m[3];

            $pendingPayload = Cache::pull("tg_pending_photo:{$fromId}:{$photoToken}");
            $fileId = is_array($pendingPayload) ? ($pendingPayload['file_id'] ?? null) : $pendingPayload;
            $captionAmount = is_array($pendingPayload) && array_key_exists('amount', $pendingPayload)
                ? $pendingPayload['amount']
                : null;
            if (!is_string($fileId) || $fileId === '') {
                TelegramService::answerCallbackQuery($callbackId, '⏳ Фото устарело. Отправьте фото чека ещё раз.', true);
                return;
            }

            $dataUri = TelegramService::downloadPhotoAsDataUri($fileId);
            if (!$dataUri) {
                TelegramService::answerCallbackQuery($callbackId, '❌ Не удалось загрузить изображение. Отправьте фото чека заново.', true);
                return;
            }

            if ($targetType === 'int') {
                $integration = Integration::with('project')->find($targetId);
                if (!$integration) {
                    TelegramService::answerCallbackQuery($callbackId, 'Интеграция не найдена.', true);
                    return;
                }
                Cache::put("tg_int_receipt:{$integration->id}", $dataUri, now()->addDays(7));
                if ($captionAmount !== null && (float) $captionAmount > 0) {
                    Cache::put("tg_int_amount:{$integration->id}", (float) $captionAmount, now()->addDays(7));
                }
                Cache::forget("tg_awaiting_receipt:{$fromId}");
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                TelegramService::answerCallbackQuery($callbackId, "📎 Чек прикреплён к #INT-{$integration->id}");
                $this->sendIntegrationReceiptAttachedReadyPrompt((string) $chatId, $integration);
                return;
            }

            $order = OtherPaymentOrder::with('project')->find($targetId);
            if (!$order) {
                TelegramService::answerCallbackQuery($callbackId, 'Заказ не найден.', true);
                return;
            }
            if (in_array($order->status, ['paid', 'rejected'], true)) {
                TelegramService::answerCallbackQuery($callbackId, "Заказ #OP-{$order->id} уже закрыт ({$order->status}).", true);
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                return;
            }

            $orderUpdate = ['receipt' => $dataUri];
            if ($captionAmount !== null && (float) $captionAmount > 0) {
                $orderUpdate['amount'] = (float) $captionAmount;
                $orderUpdate['commission'] = 0;
            }
            $order->update($orderUpdate);
            $order->refresh();
            Cache::forget("tg_awaiting_receipt:{$fromId}");

            if ($chatId && $messageId) {
                TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
            }
            TelegramService::answerCallbackQuery($callbackId, "📎 Чек прикреплён к #OP-{$order->id}");
            $this->sendReceiptAttachedReadyPrompt((string) $chatId, $order);
            return;
        }

        if (preg_match('/^otp_paid:(\d+)$/', $data, $m)) {
            $otpId = (int) $m[1];
            $payment = OneTimePayment::find($otpId);
            if (!$payment) {
                TelegramService::answerCallbackQuery($callbackId, 'Заявка не найдена.', true);
                return;
            }

            if ($payment->status === 'paid') {
                TelegramService::answerCallbackQuery($callbackId, "Заявка #OTP-{$payment->id} уже отмечена оплаченной.");
                if ($chatId && $messageId) {
                    TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
                }
                return;
            }

            $linkedOrder = OtherPaymentOrder::where('one_time_payment_id', $payment->id)
                ->where('status', 'paid')
                ->first();
            if (!$linkedOrder) {
                TelegramService::answerCallbackQuery(
                    $callbackId,
                    "Чтобы платёж #OTP-{$payment->id} попал в отчёты, укажите сумму и прикрепите чек в Кабинете финансиста на Tezi.uz.",
                    true
                );
                return;
            }

            $payment->update(['status' => 'paid']);
            TelegramService::answerCallbackQuery($callbackId, "✅ Одноразовый платёж #OTP-{$payment->id} отмечен оплаченным.");
            if ($chatId && $messageId) {
                TelegramService::clearMessageInlineKeyboard($chatId, $messageId);
            }
            TelegramService::sendMessage(
                $chatId,
                "✅ Одноразовый платёж <b>#OTP-{$payment->id}</b> (" . TelegramService::escape($payment->recipient) . ") отмечен оплаченным (" . TelegramService::escape($actorName) . ")."
            );
            ActivityLogger::requisites('ONE_TIME_PAYMENT_PAID_BOT', "Финансист {$actorName} отметил одноразовый платёж #OTP-{$payment->id} оплаченным через бота", [
                'one_time_payment_id' => $payment->id,
                'actor' => $actorName,
            ]);
            return;
        }

        TelegramService::answerCallbackQuery($callbackId);
    }

    /**
     * Handle receipt photo uploads sent in DM by a verified Financier / Super Admin.
     */
    protected function handleFinancierReceiptMessage(User $actor, array $message, string $chatId, string $fromId): void
    {
        $fileId = null;
        if (!empty($message['photo']) && is_array($message['photo'])) {
            $largest = end($message['photo']);
            $fileId = $largest['file_id'] ?? null;
        } elseif (!empty($message['document']) && is_array($message['document'])) {
            $mime = strtolower((string) ($message['document']['mime_type'] ?? ''));
            if (!str_starts_with($mime, 'image/')) {
                TelegramService::sendMessage(
                    $chatId,
                    "⚠️ Пожалуйста, отправьте <b>фото чека</b> как изображение (JPG, PNG, WebP), а не PDF или другой файл."
                );
                return;
            }
            $fileId = $message['document']['file_id'] ?? null;
        }

        if (!$fileId) {
            TelegramService::sendMessage(
                $chatId,
                "📷 Пожалуйста, отправьте именно <b>фото чека</b> (изображение), чтобы прикрепить его к платежу."
            );
            return;
        }

        $captionText = (string) ($message['caption'] ?? '');
        $captionAmount = $this->extractAmountFromText($captionText, true);

        $targetType = null; // 'order' | 'integration'
        $order = null;
        $integration = null;

        $replyMsg = $message['reply_to_message'] ?? null;
        if (is_array($replyMsg)) {
            $replyMsgId = (string) ($replyMsg['message_id'] ?? '');
            if ($replyMsgId !== '') {
                $mapped = Cache::get("tg_target_msg:{$chatId}:{$replyMsgId}");
                if (is_array($mapped) && !empty($mapped['type']) && !empty($mapped['id'])) {
                    if ($mapped['type'] === 'integration') {
                        $integration = Integration::with('project')->find((int) $mapped['id']);
                        $targetType = $integration ? 'integration' : null;
                    } elseif ($mapped['type'] === 'order') {
                        $order = OtherPaymentOrder::with('project')->find((int) $mapped['id']);
                        $targetType = $order ? 'order' : null;
                    }
                }
                if (!$order && !$integration) {
                    $legacyOrderId = Cache::get("tg_order_msg:{$chatId}:{$replyMsgId}");
                    if ($legacyOrderId) {
                        $order = OtherPaymentOrder::with('project')->find((int) $legacyOrderId);
                        $targetType = $order ? 'order' : null;
                    }
                }
            }
            if (!$order && !$integration) {
                $replyText = (string) ($replyMsg['text'] ?? $replyMsg['caption'] ?? '');
                if (preg_match('/#OP-(\d+)/i', $replyText, $m)) {
                    $order = OtherPaymentOrder::with('project')->find((int) $m[1]);
                    $targetType = $order ? 'order' : null;
                } elseif (preg_match('/#INT-(\d+)/i', $replyText, $m)) {
                    $integration = Integration::with('project')->find((int) $m[1]);
                    $targetType = $integration ? 'integration' : null;
                }
            }
        }

        if (!$order && !$integration) {
            $caption = (string) ($message['caption'] ?? $message['text'] ?? '');
            if (preg_match('/#OP-(\d+)/i', $caption, $m)) {
                $order = OtherPaymentOrder::with('project')->find((int) $m[1]);
                $targetType = $order ? 'order' : null;
            } elseif (preg_match('/#INT-(\d+)/i', $caption, $m)) {
                $integration = Integration::with('project')->find((int) $m[1]);
                $targetType = $integration ? 'integration' : null;
            }
        }

        if (!$order && !$integration) {
            $awaiting = Cache::get("tg_awaiting_receipt:{$fromId}");
            if (is_array($awaiting)) {
                $aType = $awaiting['type'] ?? (!empty($awaiting['order_id']) ? 'order' : null);
                $aId = (int) ($awaiting['id'] ?? $awaiting['order_id'] ?? 0);
                if ($aType === 'integration' && $aId > 0) {
                    $candidate = Integration::with('project')->find($aId);
                    if ($candidate && $candidate->status !== 'completed') {
                        $integration = $candidate;
                        $targetType = 'integration';
                    }
                } elseif ($aType === 'order' && $aId > 0) {
                    $candidate = OtherPaymentOrder::with('project')->find($aId);
                    if ($candidate && !in_array($candidate->status, ['paid', 'rejected'], true)) {
                        $order = $candidate;
                        $targetType = 'order';
                    }
                }
            }
        }

        if (!$order && !$integration) {
            $pendingOrders = OtherPaymentOrder::whereIn('status', ['pending', 'approved'])
                ->orderByDesc('id')
                ->limit(6)
                ->get();

            $paymentStages = KanbanColumn::getPaymentReadyStageIds();

            $pendingIntegrations = Integration::with('project')
                ->where('status', '!=', 'completed')
                ->whereIn('kanban_stage', $paymentStages)
                ->orderByDesc('id')
                ->limit(6)
                ->get()
                ->filter(fn ($int) => TelegramService::getIntegrationAmountDue($int) > 0)
                ->values();

            $totalPending = $pendingOrders->count() + $pendingIntegrations->count();
            if ($totalPending === 0) {
                TelegramService::sendMessage($chatId, "ℹ️ Сейчас нет активных заказов или интеграций, ожидающих оплаты.");
                return;
            }

            if ($totalPending === 1) {
                if ($pendingOrders->count() === 1) {
                    $order = $pendingOrders->first();
                    $targetType = 'order';
                } else {
                    $integration = $pendingIntegrations->first();
                    $targetType = 'integration';
                }
            } else {
                $photoToken = bin2hex(random_bytes(5));
                Cache::put("tg_pending_photo:{$fromId}:{$photoToken}", [
                    'file_id' => $fileId,
                    'amount' => $captionAmount,
                ], now()->addMinutes(15));
                $keyboard = [];
                foreach ($pendingOrders as $pending) {
                    $amt = number_format((float) $pending->amount, 0, '.', ' ');
                    $label = "📎 #OP-{$pending->id} — {$pending->recipient} ({$amt} UZS)";
                    if (mb_strlen($label) > 60) {
                        $label = mb_substr($label, 0, 57) . '...';
                    }
                    $keyboard[] = [
                        ['text' => $label, 'callback_data' => "attach_rcpt:order:{$pending->id}:{$photoToken}"],
                    ];
                }
                foreach ($pendingIntegrations as $int) {
                    $amt = number_format(TelegramService::getIntegrationAmountDue($int), 0, '.', ' ');
                    $curr = strtoupper((string) ($int->currency ?: 'UZS'));
                    $label = "📎 #INT-{$int->id} — {$int->blogger_name} ({$amt} {$curr})";
                    if (mb_strlen($label) > 60) {
                        $label = mb_substr($label, 0, 57) . '...';
                    }
                    $keyboard[] = [
                        ['text' => $label, 'callback_data' => "attach_rcpt:int:{$int->id}:{$photoToken}"],
                    ];
                }
                TelegramService::sendMessage(
                    $chatId,
                    "📷 Фото чека получено! Выберите, к какому платежу его прикрепить:",
                    null,
                    ['reply_markup' => ['inline_keyboard' => $keyboard]]
                );
                return;
            }
        }

        if ($targetType === 'order' && $order) {
            if (in_array($order->status, ['paid', 'rejected'], true)) {
                $statusLabel = $order->status === 'paid' ? 'уже оплачен' : 'отклонён';
                TelegramService::sendMessage($chatId, "ℹ️ Заказ <b>#OP-{$order->id}</b> {$statusLabel}.");
                return;
            }

            $dataUri = TelegramService::downloadPhotoAsDataUri((string) $fileId);
            if (!$dataUri) {
                TelegramService::sendMessage(
                    $chatId,
                    "❌ Не удалось загрузить фото чека из Telegram (поддерживаются JPG, PNG, WebP до 12 МБ). Попробуйте отправить фото ещё раз."
                );
                return;
            }

            $orderUpdate = ['receipt' => $dataUri];
            if ($captionAmount !== null && (float) $captionAmount > 0) {
                $orderUpdate['amount'] = (float) $captionAmount;
                $orderUpdate['commission'] = 0;
            }
            $order->update($orderUpdate);
            $order->refresh();
            Cache::forget("tg_awaiting_receipt:{$fromId}");
            $this->sendReceiptAttachedReadyPrompt($chatId, $order);
            return;
        }

        if ($targetType === 'integration' && $integration) {
            $dataUri = TelegramService::downloadPhotoAsDataUri((string) $fileId);
            if (!$dataUri) {
                TelegramService::sendMessage(
                    $chatId,
                    "❌ Не удалось загрузить фото чека из Telegram (поддерживаются JPG, PNG, WebP до 12 МБ). Попробуйте отправить фото ещё раз."
                );
                return;
            }

            Cache::put("tg_int_receipt:{$integration->id}", $dataUri, now()->addDays(7));
            if ($captionAmount !== null && (float) $captionAmount > 0) {
                Cache::put("tg_int_amount:{$integration->id}", (float) $captionAmount, now()->addDays(7));
            }
            Cache::forget("tg_awaiting_receipt:{$fromId}");
            $this->sendIntegrationReceiptAttachedReadyPrompt($chatId, $integration);
        }
    }

    protected function extractAmountFromText(string $text, bool $fromCaption = false): ?float
    {
        $cleaned = preg_replace('/#(?:OP|INT|OTP)-\d+/iu', ' ', trim($text));
        if (!is_string($cleaned)) {
            return null;
        }
        $cleaned = trim($cleaned);
        if ($cleaned === '') {
            return null;
        }

        $rawNum = null;
        if ($fromCaption) {
            if (preg_match('/(?:сумм[ау]|итого|summa|jami)\s*[:=\-]?\s*(\d[\d\s,.]{0,14})/iu', $cleaned, $m)) {
                $rawNum = $m[1];
            }
        } else {
            if (preg_match('/(?:сумм[ау]|итого|summa|jami)\s*[:=\-]?\s*(\d[\d\s,.]{0,14})/iu', $cleaned, $m)) {
                $rawNum = $m[1];
            } elseif (preg_match('/^\s*(\d[\d\s,.]{0,14})\s*(?:uzs|сум|so\'?m)?\s*$/iu', $cleaned, $m)) {
                $rawNum = $m[1];
            }
        }

        if ($rawNum === null) {
            return null;
        }

        $noSpaces = preg_replace('/\s+/', '', trim($rawNum));
        if (!is_string($noSpaces) || $noSpaces === '') {
            return null;
        }
        if (preg_match('/^\d{1,3}(?:[.,]\d{3})+$/', $noSpaces)) {
            $normalized = str_replace([',', '.'], '', $noSpaces);
        } else {
            $normalized = str_replace(',', '.', $noSpaces);
        }

        if (!is_numeric($normalized)) {
            return null;
        }

        $val = round((float) $normalized, 2);
        if ($val <= 0 || $val > 500000000) {
            return null;
        }

        return $val;
    }

    protected function handleFinancierAmountInput(User $actor, string $text, string $chatId, string $fromId): void
    {
        $awaiting = Cache::get("tg_awaiting_amount:{$fromId}");
        if (!is_array($awaiting) || empty($awaiting['type']) || empty($awaiting['id'])) {
            return;
        }

        $newAmount = $this->extractAmountFromText($text, false);
        if ($newAmount === null || $newAmount <= 0) {
            TelegramService::sendMessage(
                $chatId,
                "⚠️ Пожалуйста, введите итоговую сумму числом больше нуля в UZS (например: <code>1010000</code>)."
            );
            return;
        }

        Cache::forget("tg_awaiting_amount:{$fromId}");

        if ($awaiting['type'] === 'order') {
            $order = OtherPaymentOrder::with('project')->find((int) $awaiting['id']);
            if (!$order) {
                TelegramService::sendMessage($chatId, "⚠️ Заказ не найден.");
                return;
            }
            if (in_array($order->status, ['paid', 'rejected'], true)) {
                TelegramService::sendMessage($chatId, "ℹ️ Заказ <b>#OP-{$order->id}</b> уже закрыт.");
                return;
            }

            $order->update(['amount' => $newAmount, 'commission' => 0]);
            $order->refresh();
            $order->load('project');
            TelegramService::updateOtherPaymentOrderNotification($order);

            if (!empty($order->receipt)) {
                $this->sendReceiptAttachedReadyPrompt($chatId, $order);
                return;
            }

            Cache::put("tg_awaiting_receipt:{$fromId}", [
                'type' => 'order',
                'id' => $order->id,
                'order_id' => $order->id,
                'chat_id' => $chatId,
                'updated_at' => now()->timestamp,
            ], now()->addMinutes(30));

            $keyboard = [
                [
                    ['text' => '✅ Оплачено (' . number_format($newAmount, 0, '.', ' ') . ')', 'callback_data' => "op_paid:{$order->id}"],
                    ['text' => '✏️ Изменить сумму', 'callback_data' => "op_amt:{$order->id}"],
                ],
            ];
            $res = TelegramService::sendMessage(
                $chatId,
                "✅ Сумма заказа <b>#OP-{$order->id}</b> обновлена:\n"
                . "💰 Итоговая сумма: <b>" . number_format($newAmount, 0, '.', ' ') . " UZS</b>\n\n"
                . "📷 Теперь отправьте <b>фото чека</b> в ответ в этот чат, затем нажмите «✅ Оплачено».",
                null,
                ['reply_markup' => ['inline_keyboard' => $keyboard]]
            );
            if (is_array($res) && !empty($res['result']['message_id'])) {
                TelegramService::registerOrderNotificationMessage((int) $order->id, $chatId, (int) $res['result']['message_id']);
            }
            return;
        }

        if ($awaiting['type'] === 'integration') {
            $integration = Integration::with('project')->find((int) $awaiting['id']);
            if (!$integration) {
                TelegramService::sendMessage($chatId, "⚠️ Интеграция не найдена.");
                return;
            }

            Cache::put("tg_int_amount:{$integration->id}", $newAmount, now()->addDays(7));

            if (!empty(Cache::get("tg_int_receipt:{$integration->id}"))) {
                $this->sendIntegrationReceiptAttachedReadyPrompt($chatId, $integration);
                return;
            }

            $currency = strtoupper((string) ($integration->currency ?: 'UZS'));
            Cache::put("tg_awaiting_receipt:{$fromId}", [
                'type' => 'integration',
                'id' => $integration->id,
                'chat_id' => $chatId,
                'updated_at' => now()->timestamp,
            ], now()->addMinutes(30));

            $keyboard = [
                [
                    ['text' => '✅ Оплачено (' . number_format($newAmount, 0, '.', ' ') . ')', 'callback_data' => "int_paid:{$integration->id}"],
                    ['text' => '✏️ Изменить сумму', 'callback_data' => "int_amt:{$integration->id}"],
                ],
            ];
            $res = TelegramService::sendMessage(
                $chatId,
                "✅ Сумма для интеграции <b>#INT-{$integration->id}</b> обновлена:\n"
                . "💰 Итоговая сумма: <b>" . number_format($newAmount, 0, '.', ' ') . " {$currency}</b>\n\n"
                . "📷 Теперь отправьте <b>фото чека</b> в ответ в этот чат, затем нажмите «✅ Оплачено».",
                null,
                ['reply_markup' => ['inline_keyboard' => $keyboard]]
            );
            if (is_array($res) && !empty($res['result']['message_id'])) {
                TelegramService::registerTargetNotificationMessage('integration', (int) $integration->id, $chatId, (int) $res['result']['message_id']);
            }
        }
    }

    protected function resolveIntegrationRequisites(Integration $integration): array
    {
        $reqs = is_array($integration->requisites) ? $integration->requisites : [];
        if (empty($reqs['cardNumberOrIban'])) {
            $reqModel = \App\Models\BloggerRequisite::where('integration_id', $integration->id)->first();
            if ($reqModel) {
                $reqs = [
                    'recipientName' => $reqModel->recipient_name ?: $reqModel->full_name,
                    'fullName' => $reqModel->full_name,
                    'cardNumberOrIban' => $reqModel->card_number_or_iban,
                ];
            }
        }
        return $reqs;
    }

    protected function sendReceiptAttachedReadyPrompt(string $chatId, OtherPaymentOrder $order): void
    {
        $recipient = TelegramService::escape((string) ($order->recipient ?? '—'));
        $cardFormatted = TelegramService::formatCardForTelegram((string) ($order->card_or_requisites ?? '—'));
        $purpose = TelegramService::escape((string) ($order->purpose ?? '—'));
        $baseAmount = (float) ($order->amount ?? 0);
        $totalLabel = number_format($baseAmount, 0, '.', ' ');

        $keyboard = [
            [
                ['text' => "✅ Оплачено ({$totalLabel})", 'callback_data' => "op_paid:{$order->id}"],
            ],
            [
                ['text' => '✏️ Изменить сумму', 'callback_data' => "op_amt:{$order->id}"],
                ['text' => '❌ Отклонить', 'callback_data' => "op_reject:{$order->id}"],
            ],
        ];

        $res = TelegramService::sendMessage(
            $chatId,
            "📎 <b>Фото чека прикреплено к заказу #OP-{$order->id}!</b>\n"
            . "👤 <b>Кому:</b> {$recipient}\n"
            . "💳 <b>Карта / Реквизиты:</b> {$cardFormatted}\n"
            . "💰 <b>Сумма:</b> {$totalLabel} UZS\n"
            . "🎯 <b>Цель:</b> {$purpose}\n\n"
            . "Если сумма изменилась (например, из-за комиссии банка) — нажмите <b>«✏️ Изменить сумму»</b>, либо подтвердите оплату кнопкой <b>«✅ Оплачено»</b>.",
            null,
            ['reply_markup' => ['inline_keyboard' => $keyboard]]
        );

        if (is_array($res) && !empty($res['result']['message_id'])) {
            TelegramService::registerOrderNotificationMessage((int) $order->id, $chatId, (int) $res['result']['message_id']);
        }
    }

    protected function sendIntegrationReceiptAttachedReadyPrompt(string $chatId, Integration $integration): void
    {
        $reqs = $this->resolveIntegrationRequisites($integration);
        $recipient = TelegramService::escape((string) ($reqs['recipientName'] ?? $reqs['fullName'] ?? $integration->blogger_name ?? '—'));
        $cardFormatted = TelegramService::formatCardForTelegram((string) ($reqs['cardNumberOrIban'] ?? '—'));
        $amountDue = TelegramService::getIntegrationAmountDue($integration);
        $cachedAmt = (float) Cache::get("tg_int_amount:{$integration->id}", 0);
        $displayAmt = $cachedAmt > 0 ? $cachedAmt : $amountDue;
        $currency = strtoupper((string) ($integration->currency ?: 'UZS'));
        $purpose = TelegramService::escape(TelegramService::buildIntegrationPaymentPurpose($integration));
        $totalLabel = number_format($displayAmt, 0, '.', ' ');

        $keyboard = [
            [
                ['text' => "✅ Оплачено ({$totalLabel})", 'callback_data' => "int_paid:{$integration->id}"],
            ],
            [
                ['text' => '✏️ Изменить сумму', 'callback_data' => "int_amt:{$integration->id}"],
            ],
        ];

        $res = TelegramService::sendMessage(
            $chatId,
            "📎 <b>Фото чека прикреплено к интеграции #INT-{$integration->id}!</b>\n"
            . "👤 <b>Кому:</b> {$recipient} (" . TelegramService::escape((string) $integration->blogger_name) . ")\n"
            . "💳 <b>Карта / Счёт:</b> {$cardFormatted}\n"
            . "💰 <b>Сумма:</b> {$totalLabel} {$currency}\n"
            . "🎯 <b>Цель:</b> {$purpose}\n"
            . TelegramService::formatIntegrationCommentsForTelegram($integration)
            . "\n"
            . "Если сумма изменилась (например, из-за комиссии банка) — нажмите <b>«✏️ Изменить сумму»</b>, либо подтвердите оплату кнопкой <b>«✅ Оплачено»</b>.",
            null,
            ['reply_markup' => ['inline_keyboard' => $keyboard]]
        );

        if (is_array($res) && !empty($res['result']['message_id'])) {
            TelegramService::registerTargetNotificationMessage('integration', (int) $integration->id, $chatId, (int) $res['result']['message_id']);
        }
    }
}
