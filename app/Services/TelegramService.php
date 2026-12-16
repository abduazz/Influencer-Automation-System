<?php

namespace App\Services;

use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Log;

class TelegramService
{
    public static function escape($str)
    {
        return htmlspecialchars($str ?? '', ENT_QUOTES, 'UTF-8');
    }

    public static function buildTelegramMessageUrl($resData, $fallbackChatId = null, $threadId = null, array $allMessageIds = [])
    {
        if (!is_array($resData) || !isset($resData['result'])) {
            return null;
        }

        $messageId = null;
        $chatId = null;

        if (isset($resData['result']['message_id'])) {
            $messageId = $resData['result']['message_id'];
            $chatId = $resData['result']['chat']['id'] ?? $fallbackChatId;
        } elseif (isset($resData['result'][0]['message_id'])) {
            $messageId = $resData['result'][0]['message_id'];
            $chatId = $resData['result'][0]['chat']['id'] ?? $fallbackChatId;
        }

        if (!$messageId || !$chatId) {
            return null;
        }

        $allMessageIds = array_values(array_unique(array_filter(array_map('intval', $allMessageIds))));
        if (!empty($allMessageIds) && !in_array((int) $messageId, $allMessageIds, true)) {
            array_unshift($allMessageIds, (int) $messageId);
        }
        $idPart = !empty($allMessageIds) ? implode(',', $allMessageIds) : (string) $messageId;

        $chatIdStr = (string) $chatId;
        if (str_starts_with($chatIdStr, '-100')) {
            $cleanChatId = substr($chatIdStr, 4);
        } elseif (str_starts_with($chatIdStr, '-')) {
            $cleanChatId = substr($chatIdStr, 1);
        } else {
            $cleanChatId = $chatIdStr;
        }

        $parsedThreadId = self::parseThreadId($threadId);
        if ($parsedThreadId) {
            return "https://t.me/c/{$cleanChatId}/{$parsedThreadId}/{$idPart}";
        }

        return "https://t.me/c/{$cleanChatId}/{$idPart}";
    }

    public static function parseThreadId($rawThreadId): ?int
    {
        if (blank($rawThreadId)) {
            return null;
        }
        $val = null;
        $str = trim((string) $rawThreadId);
        if (is_numeric($str)) {
            $val = (int) $str;
        } elseif (preg_match('#(?:https?://)?t\.me/c/\d+/(\d+)#i', $str, $matches)) {
            $val = (int) $matches[1];
        } elseif (preg_match('/\/(\d+)\/?$/', $str, $matches)) {
            $val = (int) $matches[1];
        }
        // Thread/Topic IDs in Telegram supergroup forums are ALWAYS positive numbers (> 0).
        // If someone accidentally pasted a chat ID (e.g. -1004329107459), ignore it.
        if ($val !== null && $val > 0) {
            return $val;
        }
        return null;
    }

    public static function parseChatId($rawChatId): ?string
    {
        if (blank($rawChatId)) {
            return null;
        }
        $str = trim((string) $rawChatId);
        // Handle links like https://t.me/c/4300590958/327 or https://t.me/c/4300590958
        if (preg_match('#(?:https?://)?t\.me/c/(\d+)#i', $str, $matches)) {
            return '-100' . $matches[1];
        }
        // If user already entered with -100 or -
        if (str_starts_with($str, '-100') || str_starts_with($str, '-')) {
            return $str;
        }
        // If user entered 1004300590958 (omitted the minus sign)
        if (str_starts_with($str, '100') && strlen($str) >= 11) {
            return '-' . $str;
        }
        // If user entered only positive digits >= 8 characters (e.g. 4300590958 copied from t.me/c/4300590958)
        if (preg_match('/^\d{8,}$/', $str)) {
            return '-100' . $str;
        }
        return $str;
    }

    protected static function httpClient(int $timeout = 15): \Illuminate\Http\Client\PendingRequest
    {
        return Http::connectTimeout(5)->timeout($timeout);
    }

    protected static function isThreadFallbackError(string $body): bool
    {
        $lower = strtolower($body);
        return str_contains($lower, 'thread not found')
            || str_contains($lower, 'topic_closed')
            || str_contains($lower, 'topic_deleted');
    }

    /**
     * Format a bank card / requisites string for Telegram HTML so tapping <code> copies clean digits.
     */
    public static function formatCardForTelegram(?string $raw): string
    {
        $trimmed = trim((string) ($raw ?? ''));
        if ($trimmed === '' || $trimmed === '—') {
            return '<code>—</code>';
        }

        // Case 1: Pure card / account number possibly separated by spaces or hyphens -> strip separators
        if (preg_match('/^[\d\s\-]{12,28}$/', $trimmed)) {
            $digits = preg_replace('/\D+/', '', $trimmed);
            if ($digits !== '') {
                return '<code>' . self::escape($digits) . '</code>';
            }
        }

        // Case 2: Mixed requisites text containing a 16-20 digit card number -> isolate pure digits into <code>
        if (preg_match('/(?<!\d)((?:\d[ \-]?){15,19}\d)(?!\d)/', $trimmed, $m)) {
            $rawMatch = $m[1];
            $digits = preg_replace('/\D+/', '', $rawMatch);
            if (strlen($digits) >= 16) {
                $rest = trim(preg_replace('/\s{2,}/', ' ', str_replace($rawMatch, '', $trimmed)));
                $restClean = trim($rest, " \t\n\r\0\x0B-,;:");
                if ($restClean !== '') {
                    return '<code>' . self::escape($digits) . '</code> — ' . self::escape($restClean);
                }
                return '<code>' . self::escape($digits) . '</code>';
            }
        }

        return '<code>' . self::escape($trimmed) . '</code>';
    }

    /**
     * Enforce Telegram's 1024-character media caption limit safely on UTF-8 boundaries.
     *
     * @return array{0: ?string, 1: bool} [$safeCaption, $isHtml]
     */
    protected static function prepareSafeCaption(?string $caption, bool $preferHtml = true): array
    {
        if (blank($caption)) {
            return [null, false];
        }

        if ($preferHtml && mb_strlen($caption, 'UTF-8') <= 1024) {
            return [$caption, true];
        }

        $plain = strip_tags($caption);
        if (mb_strlen($plain, 'UTF-8') > 1024) {
            $plain = mb_substr($plain, 0, 1020, 'UTF-8') . '…';
        }

        return [$plain, false];
    }

    /**
     * Send a photo with automatic supergroup migration, topic fallback, and HTML->plain retry.
     *
     * @return array{response: array|false, chat_id: string, thread_id: mixed}
     */
    protected static function sendPhotoWithRetries(
        string $token,
        string $chatId,
        $threadId,
        string $binaryData,
        string $filename,
        string $mimeType,
        string $htmlCaption
    ): array {
        $threadId = self::parseThreadId($threadId);
        $currentChatId = (string) $chatId;

        $postPhoto = function (string $targetChatId, $targetThreadId, ?string $captionText, bool $htmlMode) use ($token, $binaryData, $filename, $mimeType) {
            $params = [
                'chat_id' => $targetChatId,
            ];
            if (!blank($captionText)) {
                $params['caption'] = $captionText;
            }
            if ($htmlMode) {
                $params['parse_mode'] = 'HTML';
            }
            if ($targetThreadId) {
                $params['message_thread_id'] = $targetThreadId;
            }

            return self::httpClient(20)
                ->attach('photo', $binaryData, $filename, ['Content-Type' => $mimeType])
                ->post("https://api.telegram.org/bot{$token}/sendPhoto", $params);
        };

        $attemptWithChatRetries = function (?string $captionText, bool $htmlMode) use (&$currentChatId, &$threadId, $postPhoto) {
            $response = $postPhoto($currentChatId, $threadId, $captionText, $htmlMode);
            if ($response->successful()) {
                return ['ok' => true, 'json' => $response->json(), 'body' => ''];
            }

            $body = $response->body();
            $resData = json_decode($body, true);
            if (isset($resData['parameters']['migrate_to_chat_id'])) {
                $currentChatId = (string) $resData['parameters']['migrate_to_chat_id'];
                Log::info("Telegram group upgraded to supergroup. Migrating chat ID to {$currentChatId}");
                $response = $postPhoto($currentChatId, $threadId, $captionText, $htmlMode);
                if ($response->successful()) {
                    return ['ok' => true, 'json' => $response->json(), 'body' => ''];
                }
                $body = $response->body();
            }

            if ($threadId && self::isThreadFallbackError($body)) {
                Log::warning("Telegram thread {$threadId} rejected in chat {$currentChatId}, retrying photo without thread ID");
                $threadId = null;
                $response = $postPhoto($currentChatId, null, $captionText, $htmlMode);
                if ($response->successful()) {
                    return ['ok' => true, 'json' => $response->json(), 'body' => ''];
                }
                $body = $response->body();
            }

            return ['ok' => false, 'json' => false, 'body' => $body];
        };

        [$safeCaption, $useHtml] = self::prepareSafeCaption($htmlCaption, true);
        $first = $attemptWithChatRetries($safeCaption, $useHtml);
        if ($first['ok']) {
            return ['response' => $first['json'], 'chat_id' => $currentChatId, 'thread_id' => $threadId];
        }

        if ($useHtml) {
            Log::warning("Telegram sendPhoto HTML failed, retrying plain: " . $first['body']);
            [$plainCaption] = self::prepareSafeCaption($htmlCaption, false);
            $second = $attemptWithChatRetries($plainCaption, false);
            if ($second['ok']) {
                return ['response' => $second['json'], 'chat_id' => $currentChatId, 'thread_id' => $threadId];
            }
        } else {
            Log::warning("Telegram sendPhoto failed: " . $first['body']);
        }

        return ['response' => false, 'chat_id' => $currentChatId, 'thread_id' => $threadId];
    }

    public static function resolveReportDestinations($report): array
    {
        if ($report && is_object($report) && method_exists($report, 'loadMissing')) {
            $report->loadMissing('project');
        }

        $projectsToRoute = collect();
        if ($report?->project) {
            $projectsToRoute->push($report->project);
        } elseif (!empty($report?->slots_config) && is_array($report->slots_config)) {
            $projectIds = collect($report->slots_config)
                ->pluck('projectId')
                ->filter(fn ($id) => is_numeric($id) && (int) $id > 0)
                ->map(fn ($id) => (int) $id)
                ->unique()
                ->values();
            if ($projectIds->isNotEmpty()) {
                $projectsToRoute = \App\Models\Project::whereIn('id', $projectIds)->get();
            }
        }

        $primaryProject = $projectsToRoute->first();
        $mainChatId = config('services.telegram.reports_chat_id') ?: config('services.telegram.chat_id');
        $mainThreadId = self::parseThreadId($primaryProject?->telegram_thread_id ?? null);

        $destinations = [];
        $seen = [];
        if ($mainChatId) {
            $mainKey = (string) $mainChatId . '|' . ($mainThreadId ?? '');
            $seen[$mainKey] = true;
            $destinations[] = [
                'chat_id' => (string) $mainChatId,
                'thread_id' => $mainThreadId,
                'is_primary' => true,
            ];
        }

        foreach ($projectsToRoute as $proj) {
            $projectChatId = self::parseChatId($proj->telegram_chat_id ?? null);
            $projectTopicId = self::parseThreadId($proj->telegram_topic_id ?? null);
            if (!$projectChatId) {
                continue;
            }
            $destKey = (string) $projectChatId . '|' . ($projectTopicId ?? '');
            if (isset($seen[$destKey])) {
                continue;
            }
            $seen[$destKey] = true;
            $destinations[] = [
                'chat_id' => (string) $projectChatId,
                'thread_id' => $projectTopicId,
                'is_primary' => false,
            ];
        }

        return $destinations;
    }

    public static function resolveSubmissionDestinations($integration): array
    {
        if ($integration && is_object($integration) && method_exists($integration, 'loadMissing')) {
            $integration->loadMissing('project');
        }

        $project = $integration->project ?? null;

        $mainChatId = config('services.telegram.submissions_chat_id')
            ?: config('services.telegram.reports_chat_id')
            ?: config('services.telegram.chat_id');
        $mainThreadId = self::parseThreadId($project?->telegram_submissions_thread_id ?? null)
            ?: self::parseThreadId($project?->telegram_thread_id ?? null);

        $destinations = [];
        if ($mainChatId) {
            $destinations[] = [
                'chat_id' => (string) $mainChatId,
                'thread_id' => $mainThreadId,
                'is_primary' => true,
            ];
        }

        $projectChatId = self::parseChatId($project?->telegram_chat_id ?? null);
        $projectTopicId = self::parseThreadId($project?->telegram_submissions_topic_id ?? null)
            ?: self::parseThreadId($project?->telegram_topic_id ?? null);

        if ($projectChatId) {
            $isDuplicateOfMain = isset($destinations[0])
                && (string) $projectChatId === (string) $destinations[0]['chat_id']
                && $projectTopicId === $destinations[0]['thread_id'];

            if (!$isDuplicateOfMain) {
                $destinations[] = [
                    'chat_id' => (string) $projectChatId,
                    'thread_id' => $projectTopicId,
                    'is_primary' => false,
                ];
            }
        }

        return $destinations;
    }

    public static function sendMessage($chatId, $text, $threadId = null, array $options = [])
    {
        $threadId = self::parseThreadId($threadId);
        $token = config('services.telegram.bot_token');
        if (!$token || !$chatId) {
            Log::info("Telegram Bot Token or Chat ID not set. Message: \n" . $text);
            return false;
        }

        $currentChatId = $chatId;

        $attemptPost = function (array $params) use ($token, &$currentChatId, &$threadId) {
            $response = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/sendMessage", $params);
            if ($response->successful()) {
                return ['ok' => true, 'json' => $response->json(), 'body' => ''];
            }

            $body = $response->body();
            $resData = json_decode($body, true);
            if (isset($resData['parameters']['migrate_to_chat_id'])) {
                $currentChatId = $resData['parameters']['migrate_to_chat_id'];
                Log::info("Telegram group upgraded to supergroup. Migrating chat ID from {$params['chat_id']} to {$currentChatId}");
                $params['chat_id'] = $currentChatId;
                $response = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/sendMessage", $params);
                if ($response->successful()) {
                    return ['ok' => true, 'json' => $response->json(), 'body' => ''];
                }
                $body = $response->body();
            }

            if ($threadId && self::isThreadFallbackError($body)) {
                Log::warning("Telegram thread {$threadId} rejected in chat {$params['chat_id']}, retrying without thread ID");
                $threadId = null;
                unset($params['message_thread_id']);
                $response = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/sendMessage", $params);
                if ($response->successful()) {
                    return ['ok' => true, 'json' => $response->json(), 'body' => ''];
                }
                $body = $response->body();
            }

            return ['ok' => false, 'json' => false, 'body' => $body];
        };

        try {
            $params = [
                'chat_id' => $currentChatId,
                'text' => $text,
                'parse_mode' => 'HTML',
            ];
            if ($threadId) {
                $params['message_thread_id'] = $threadId;
            }
            if (!empty($options['link_preview_options'])) {
                $params['link_preview_options'] = $options['link_preview_options'];
            }
            if (!empty($options['reply_markup'])) {
                $params['reply_markup'] = is_string($options['reply_markup'])
                    ? $options['reply_markup']
                    : json_encode($options['reply_markup'], JSON_UNESCAPED_UNICODE);
            }
            if (!empty($options['reply_to_message_id'])) {
                $params['reply_to_message_id'] = (int) $options['reply_to_message_id'];
                $params['allow_sending_without_reply'] = true;
            }

            // First attempt: HTML parse mode
            $first = $attemptPost($params);
            if ($first['ok']) {
                return $first['json'];
            }

            Log::warning("Telegram HTML sendMessage failed, retrying as plain text without link_preview_options. Error: " . $first['body']);

            // Second attempt: strip HTML tags and drop link_preview_options (external URLs or preview errors can otherwise fail both attempts)
            $plainParams = [
                'chat_id' => $currentChatId,
                'text' => strip_tags($text),
            ];
            if ($threadId) {
                $plainParams['message_thread_id'] = $threadId;
            }

            $second = $attemptPost($plainParams);
            if ($second['ok']) {
                return $second['json'];
            }

            Log::error("Telegram API Error (both HTML and plain): " . $second['body']);
            return false;
        } catch (\Throwable $e) {
            Log::error("Telegram exception: " . $e->getMessage());
            return false;
        }
    }

    /**
     * Sends an album of photos (media group) to Telegram with robust error handling,
     * UTF-8 multibyte safety, HTML parse-error retry, thread fallback, and chat migration handling.
     */
    public static function sendMediaGroup($chatId, array $items, ?string $caption = null, $threadId = null, bool $useHtml = true)
    {
        $token = config('services.telegram.bot_token');
        if (!$token || !$chatId || empty($items)) {
            Log::info("Telegram Bot Token or Chat ID not set or empty items for sendMediaGroup.");
            return false;
        }

        $threadId = self::parseThreadId($threadId);
        $currentChatId = $chatId;

        $doRequest = function ($targetChatId, $targetThreadId, $targetCaption, $targetUseHtml) use ($token, $items) {
            $media = [];
            $httpReq = self::httpClient(25)->asMultipart();

            foreach ($items as $idx => $item) {
                $field = "photo_{$idx}";
                $type = $item['type'] ?? 'photo';
                $mediaItem = [
                    'type' => $type,
                    'media' => "attach://{$field}",
                ];

                if ($idx === 0 && !blank($targetCaption)) {
                    $mediaItem['caption'] = $targetCaption;
                    if ($targetUseHtml) {
                        $mediaItem['parse_mode'] = 'HTML';
                    }
                }

                $media[] = $mediaItem;

                $ext = $item['ext'] ?? 'jpg';
                $filename = $item['filename'] ?? ("receipt_{$idx}.{$ext}");
                $headers = [];
                if (!empty($item['mimeType'])) {
                    $headers['Content-Type'] = $item['mimeType'];
                }

                $httpReq->attach($field, $item['binary'], $filename, $headers);
            }

            $mediaParams = [
                'chat_id' => $targetChatId,
                'media' => json_encode($media, JSON_UNESCAPED_SLASHES | JSON_UNESCAPED_UNICODE),
            ];
            if ($targetThreadId) {
                $mediaParams['message_thread_id'] = $targetThreadId;
            }

            return $httpReq->post("https://api.telegram.org/bot{$token}/sendMediaGroup", $mediaParams);
        };

        $attemptMedia = function ($targetCaption, $targetUseHtml) use (&$currentChatId, &$threadId, $doRequest) {
            $response = $doRequest($currentChatId, $threadId, $targetCaption, $targetUseHtml);
            if ($response->successful()) {
                return ['ok' => true, 'json' => $response->json(), 'body' => ''];
            }

            $body = $response->body();
            $resData = json_decode($body, true);
            if (isset($resData['parameters']['migrate_to_chat_id'])) {
                $currentChatId = $resData['parameters']['migrate_to_chat_id'];
                Log::info("Telegram group upgraded to supergroup. Migrating chat ID to {$currentChatId}");
                $response = $doRequest($currentChatId, $threadId, $targetCaption, $targetUseHtml);
                if ($response->successful()) {
                    return ['ok' => true, 'json' => $response->json(), 'body' => ''];
                }
                $body = $response->body();
            }

            if ($threadId && self::isThreadFallbackError($body)) {
                Log::warning("Telegram thread {$threadId} rejected for mediaGroup in chat {$currentChatId}, retrying without thread ID");
                $threadId = null;
                $response = $doRequest($currentChatId, null, $targetCaption, $targetUseHtml);
                if ($response->successful()) {
                    return ['ok' => true, 'json' => $response->json(), 'body' => ''];
                }
                $body = $response->body();
            }

            return ['ok' => false, 'json' => false, 'body' => $body];
        };

        [$safeCaption, $useHtml] = self::prepareSafeCaption($caption, $useHtml);

        $first = $attemptMedia($safeCaption, $useHtml);
        if ($first['ok']) {
            return $first['json'];
        }

        if ($useHtml && !blank($caption)) {
            Log::warning("Telegram sendMediaGroup HTML failed ({$first['body']}), retrying as plain text caption");
            [$plainCaption] = self::prepareSafeCaption($caption, false);
            $second = $attemptMedia($plainCaption, false);
            if ($second['ok']) {
                return $second['json'];
            }
            Log::warning("Telegram sendMediaGroup plain retry failed: " . $second['body']);
        } else {
            Log::warning("Telegram sendMediaGroup failed: " . $first['body']);
        }

        return false;
    }

    public static function buildReportNotificationText($report, $lang = 'uz', $createdByName = null, $isUpdate = false): string
    {
        $locales = [
            'ru' => [
                'new_report' => '📝 <b>Создан новый отчет!</b>',
                'updated_report' => '✏️ <b>Отчет обновлен!</b>',
                'report_id' => '🆔 <b>ID отчета:</b>',
                'date' => '📅 <b>Дата:</b>',
                'project' => '📂 <b>Проект:</b>',
                'blogger' => '👤 <b>Блогер:</b>',
                'platform' => '📱 <b>Платформа:</b>',
                'slots_count' => '🔢 <b>Количество слотов:</b>',
                'price_per_slot' => '💵 <b>Цена за слот:</b>',
                'total_amount' => '💰 <b>Итоговая сумма:</b>',
                'created_by' => '✍️ <b>Создан кем:</b>',
                'purpose' => '🎯 <b>Назначение:</b>',
                'comments' => '💬 <b>Комментарии:</b>',
            ],
            'en' => [
                'new_report' => '📝 <b>New Report Created!</b>',
                'updated_report' => '✏️ <b>Report Updated!</b>',
                'report_id' => '🆔 <b>Report ID:</b>',
                'date' => '📅 <b>Date:</b>',
                'project' => '📂 <b>Project:</b>',
                'blogger' => '👤 <b>Blogger:</b>',
                'platform' => '📱 <b>Platform:</b>',
                'slots_count' => '🔢 <b>Slots Count:</b>',
                'price_per_slot' => '💵 <b>Price per Slot:</b>',
                'total_amount' => '💰 <b>Total Amount:</b>',
                'created_by' => '✍️ <b>Created by:</b>',
                'purpose' => '🎯 <b>Purpose:</b>',
                'comments' => '💬 <b>Comments:</b>',
            ],
            'uz' => [
                'new_report' => '📝 <b>Yangi hisobot yaratildi!</b>',
                'updated_report' => '✏️ <b>Hisobot yangilandi!</b>',
                'report_id' => '🆔 <b>Hisobot IDsi:</b>',
                'date' => '📅 <b>Sana:</b>',
                'project' => '📂 <b>Loyiha:</b>',
                'blogger' => '👤 <b>Blogger:</b>',
                'platform' => '📱 <b>Platforma:</b>',
                'slots_count' => '🔢 <b>Slotlar soni:</b>',
                'price_per_slot' => '💵 <b>Slot narxi:</b>',
                'total_amount' => '💰 <b>Jami summa:</b>',
                'created_by' => '✍️ <b>Kim tomonidan yaratildi:</b>',
                'purpose' => '🎯 <b>Maqsadi:</b>',
                'comments' => '💬 <b>Izohlar:</b>',
            ]
        ];

        // Safe fallback for language key
        $l = isset($locales[$lang]) ? $lang : 'uz';
        $t = $locales[$l];

        // Suffix attached to Total Amount describing payment type
        $paymentTypeSuffix = '';
        if ($report->payment_type === 'full') {
            $paymentTypeSuffix = '(Full)';
        } else if ($report->payment_type === 'prepaid') {
            if ($report->slots_count > 0 && $report->paid_slots_count > 0) {
                $percentage = round(($report->paid_slots_count / $report->slots_count) * 100);
                $paymentTypeSuffix = "(Prepaid {$percentage}%)";
            } else {
                $paymentTypeSuffix = '(Prepaid)';
            }
        } else if ($report->payment_type === 'remaining') {
            $paymentTypeSuffix = '(Remaining)';
        } else if ($report->payment_type === 'other') {
            $paymentTypeSuffix = '(Other)';
        }

        $projectName = $report->project?->name ?? '—';
        $title = $isUpdate ? $t['updated_report'] : $t['new_report'];

        $text = "{$title}\n\n";
        if (!empty($report->id)) {
            $formattedId = (!empty($report->formatted_id))
                ? $report->formatted_id
                : ((!empty($report->project?->prefix))
                    ? ('#' . strtoupper(trim((string) $report->project->prefix)) . '-' . $report->id)
                    : "#{$report->id}");
            $text .= "{$t['report_id']} {$formattedId}\n";
        }
        $creator = $createdByName ?: $report->created_by;
        if ($creator) {
            $text .= "{$t['created_by']} " . self::escape($creator) . "\n";
        }
        $dateStr = $report->date ? (\is_string($report->date) ? substr($report->date, 0, 10) : $report->date->format('Y-m-d')) : '—';
        $text .= "{$t['date']} {$dateStr}\n";
        $text .= "{$t['project']} " . self::escape($projectName) . "\n";

        if ($report->payment_type !== 'other') {
            $bloggerLine = self::escape($report->channel_blogger ?? '—');
            if (!empty($report->blogger_page_link)) {
                $bloggerLine .= " - " . self::escape($report->blogger_page_link);
            }
            $text .= "{$t['blogger']} {$bloggerLine}\n";
            $text .= "{$t['platform']} " . self::escape($report->platform ?? '—') . "\n";
            if ($report->payment_type === 'remaining') {
                $slotsLabel = $lang === 'ru' ? '🔢 <b>Доплачено слотов:</b>' : ($lang === 'uz' ? '🔢 <b>Qo\'shimcha to\'langan slotlar:</b>' : '🔢 <b>Remaining Paid Slots:</b>');
                $text .= "{$slotsLabel} " . ($report->paid_slots_count ?? '0') . "\n";
            } else {
                $text .= "{$t['slots_count']} " . ($report->slots_count ?? '0') . "\n";
            }
            $text .= "{$t['price_per_slot']} " . number_format($report->price_per_slot ?? 0, 0, '.', ' ') . " UZS\n";
        } else {
            if (!empty($report->destination)) {
                $text .= "{$t['purpose']} " . self::escape($report->destination) . "\n";
            }
        }

        $text .= "{$t['total_amount']} " . number_format($report->total_amount ?? 0, 0, '.', ' ') . " UZS";
        if ($paymentTypeSuffix !== '') {
            $text .= " - {$paymentTypeSuffix}";
        }
        $text .= "\n";

        $commission = (float) ($report->commission ?? 0);
        if ($commission > 0) {
            $commLabel = $l === 'ru'
                ? '🏦 <b>В т.ч. комиссия банка:</b>'
                : ($l === 'uz' ? '🏦 <b>Shu jumladan bank komissiyasi:</b>' : '🏦 <b>Incl. bank commission:</b>');
            $text .= "{$commLabel} " . number_format($commission, 0, '.', ' ') . " UZS\n";
        }

        if (!empty($report->comments)) {
            $text .= "{$t['comments']} " . self::escape($report->comments) . "\n";
        }

        return $text;
    }

    public static function sendReportNotification($report, $receiptBase64 = null, $lang = 'uz', $createdByName = null)
    {
        $destinations = self::resolveReportDestinations($report);
        if (empty($destinations)) {
            Log::info("No telegram report destinations resolved.");
            return false;
        }

        $token = config('services.telegram.bot_token');
        $text = self::buildReportNotificationText($report, $lang, $createdByName, false);

        $receiptList = [];
        if (is_array($receiptBase64)) {
            $receiptList = array_values(array_filter($receiptBase64));
        } elseif (is_string($receiptBase64) && !empty($receiptBase64)) {
            $trimmed = trim($receiptBase64);
            if (str_starts_with($trimmed, '[') && str_ends_with($trimmed, ']')) {
                $decoded = json_decode($trimmed, true);
                if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                    $receiptList = array_values(array_filter($decoded));
                } else {
                    $receiptList = [$receiptBase64];
                }
            } else {
                $receiptList = [$receiptBase64];
            }
        } elseif (isset($report->receipts) && is_array($report->receipts)) {
            $receiptList = $report->receipts;
        }

        $parsedReceipts = [];
        foreach ($receiptList as $item) {
            if (is_string($item) && preg_match('/^data:(image\/[\w.+-]+);base64,(.+)$/i', $item, $matches)) {
                $mimeType = strtolower($matches[1]);
                if (!str_starts_with($mimeType, 'image/')) {
                    continue;
                }
                $ext = 'jpg';
                if (str_contains($mimeType, 'png'))
                    $ext = 'png';
                elseif (str_contains($mimeType, 'webp'))
                    $ext = 'webp';
                elseif (str_contains($mimeType, 'jpeg'))
                    $ext = 'jpg';

                $parsedReceipts[] = [
                    'mimeType' => $mimeType,
                    'binary' => base64_decode($matches[2]),
                    'ext' => $ext,
                ];
            }
        }

        $sendToDestination = function (array $dest) use ($token, $text, $parsedReceipts, $report, $lang) {
            $chatId = $dest['chat_id'];
            $threadId = $dest['thread_id'];
            $isPrimary = $dest['is_primary'] ?? false;

            if (!$token || !$chatId) {
                return false;
            }

            try {
                // If a single Base64 photo is provided, send it as photo directly
                if (count($parsedReceipts) === 1) {
                    $receiptItem = $parsedReceipts[0];
                    $binaryData = $receiptItem['binary'];
                    $ext = $receiptItem['ext'] ?? 'jpg';
                    $mimeType = $receiptItem['mimeType'] ?? 'image/jpeg';
                    $filename = "receipt.{$ext}";

                    $photoResult = self::sendPhotoWithRetries($token, (string) $chatId, $threadId, $binaryData, $filename, $mimeType, $text);
                    if ($photoResult['response']) {
                        self::recordReportTelegramUrl($report, $photoResult['response'], $photoResult['chat_id'], $photoResult['thread_id'], [], $isPrimary);
                        return true;
                    }

                    // Fallback: send text first, then photo
                    $msgRes = self::sendMessage($chatId, $text, $threadId);
                    if ($msgRes) {
                        self::recordReportTelegramUrl($report, $msgRes, $chatId, $threadId, [], $isPrimary);
                    }

                    $fallbackPhoto = self::sendPhotoWithRetries($token, (string) $chatId, $threadId, $binaryData, $filename, $mimeType, '📎 Чек/Скриншот оплаты');
                    if (!$msgRes && $fallbackPhoto['response']) {
                        self::recordReportTelegramUrl($report, $fallbackPhoto['response'], $fallbackPhoto['chat_id'], $fallbackPhoto['thread_id'], [], $isPrimary);
                    }
                    return (bool) ($msgRes || $fallbackPhoto['response']);
                }

                // If multiple Base64 photo receipts are provided, send as album
                if (count($parsedReceipts) > 1) {
                    $chunks = array_chunk($parsedReceipts, 10);
                    $firstResult = null;
                    $allMessageIds = [];

                    foreach ($chunks as $chunkIdx => $chunk) {
                        $chunkCaption = null;
                        $useHtml = false;

                        if ($chunkIdx === 0) {
                            $chunkCaption = $text;
                            $useHtml = (mb_strlen($text, 'UTF-8') <= 1024);
                        } else {
                            $chunkNum = $chunkIdx + 1;
                            $chunkCaption = $lang === 'ru'
                                ? "📎 Чеки (часть {$chunkNum})"
                                : ($lang === 'uz' ? "📎 Cheklar ({$chunkNum}-qism)" : "📎 Receipts (part {$chunkNum})");
                            $useHtml = false;
                        }

                        if (count($chunk) >= 2) {
                            $res = self::sendMediaGroup($chatId, $chunk, $chunkCaption, $threadId, $useHtml);
                            if ($res && !empty($res['result']) && is_array($res['result'])) {
                                foreach ($res['result'] as $msg) {
                                    if (!empty($msg['message_id'])) {
                                        $allMessageIds[] = (int) $msg['message_id'];
                                    }
                                }
                            }
                        } else {
                            $single = $chunk[0];
                            $singleExt = $single['ext'] ?? 'jpg';
                            $singleMime = $single['mimeType'] ?? 'image/jpeg';
                            $singleRes = self::sendPhotoWithRetries($token, (string) $chatId, $threadId, $single['binary'], "receipt_extra.{$singleExt}", $singleMime, $chunkCaption ?? '');
                            $res = $singleRes['response'];
                            if ($res && !empty($res['result']['message_id'])) {
                                $allMessageIds[] = (int) $res['result']['message_id'];
                            }
                        }

                        if ($chunkIdx === 0) {
                            $firstResult = $res;
                        }
                    }

                    if ($firstResult) {
                        self::recordReportTelegramUrl($report, $firstResult, $chatId, $threadId, $allMessageIds, $isPrimary);
                        return true;
                    }

                    Log::warning("Telegram sendMediaGroup failed for chat {$chatId}, falling back to individual messages");
                    $msgRes = self::sendMessage($chatId, $text, $threadId);
                    if ($msgRes) {
                        self::recordReportTelegramUrl($report, $msgRes, $chatId, $threadId, [], $isPrimary);
                    }

                    $anyPhotoOk = false;
                    foreach ($parsedReceipts as $idx => $item) {
                        $ext = $item['ext'] ?? 'jpg';
                        $mimeType = $item['mimeType'] ?? 'image/jpeg';
                        $filename = "receipt_" . ($idx + 1) . ".{$ext}";
                        $fallbackCap = '📎 Чек ' . ($idx + 1) . ' из ' . count($parsedReceipts);
                        $fbRes = self::sendPhotoWithRetries($token, (string) $chatId, $threadId, $item['binary'], $filename, $mimeType, $fallbackCap);
                        if ($fbRes['response']) {
                            $anyPhotoOk = true;
                        }
                    }
                    return (bool) ($msgRes || $anyPhotoOk);
                }

                // If text only (0 receipts)
                $msgRes = self::sendMessage($chatId, $text, $threadId);
                if ($msgRes) {
                    self::recordReportTelegramUrl($report, $msgRes, $chatId, $threadId, [], $isPrimary);
                    return true;
                }
                return false;
            } catch (\Throwable $e) {
                Log::error("Error sending report notification to chat {$chatId}: " . $e->getMessage());
                return false;
            }
        };

        $anySuccess = false;
        foreach ($destinations as $dest) {
            if ($dest['is_primary']) {
                if ($sendToDestination($dest)) {
                    $anySuccess = true;
                }
            } else {
                try {
                    $dupSuccess = $sendToDestination($dest);
                    if ($dupSuccess) {
                        $anySuccess = true;
                        Log::info("Sent duplicate report notification to project chat {$dest['chat_id']} for report #{$report->id}");
                    } else {
                        Log::warning("Failed to duplicate report notification to project chat {$dest['chat_id']} for report #{$report->id}. Make sure the bot is added to that group with permission to send messages.");
                    }
                } catch (\Throwable $e) {
                    Log::error("Failed to duplicate report notification to project chat {$dest['chat_id']}: " . $e->getMessage());
                }
            }
        }

        return $anySuccess;
    }

    /**
     * After a payment is completed with a receipt photo, deliver the generated Report
     * to BOTH the main reports group AND the project's group/topic + Google Sheets.
     */
    public static function dispatchCompletedReportDelivery(
        \App\Models\Report $report,
        string $receipt,
        string $lang = 'ru',
        ?string $actorName = null
    ): void {
        try {
            $report->loadMissing('project');
            $tgSuccess = self::sendReportNotification($report, [$receipt], $lang, $actorName ?: $report->created_by);
            if ($tgSuccess) {
                $report->update(['telegram_sent' => true]);
            }
        } catch (\Throwable $e) {
            Log::error('Failed to send completed payment report to Telegram groups: ' . $e->getMessage(), [
                'report_id' => $report->id,
            ]);
        }

        dispatch(function () use ($report) {
            try {
                $report->loadMissing('project');
                $sheetsSuccess = \App\Services\GoogleSheetsService::appendReport($report);
                if ($sheetsSuccess) {
                    $report->update(['sheets_sent' => true]);
                }
            } catch (\Throwable $e) {
                Log::error('Failed to append completed payment report to Google Sheets: ' . $e->getMessage(), [
                    'report_id' => $report->id,
                ]);
            }
        })->afterResponse();
    }

    protected static function recordReportTelegramUrl($report, $resData, $chatId, $threadId = null, array $allMessageIds = [], bool $isPrimary = true): void
    {
        if (!$report || !is_object($report) || !($report instanceof \App\Models\Report)) {
            return;
        }
        $tgUrl = self::buildTelegramMessageUrl($resData, $chatId, $threadId, $allMessageIds);
        if ($tgUrl) {
            try {
                $field = $isPrimary ? 'telegram_message_url' : 'telegram_duplicate_message_url';
                $report->update([$field => $tgUrl]);
                Log::info("Saved {$field} for report #{$report->id}: {$tgUrl}");
            } catch (\Throwable $e) {
                Log::error("Failed to save {$field} for report #{$report->id}: " . $e->getMessage());
            }
        }
    }

    public static function extractMessageIdentifiers($report): ?array
    {
        if (!$report) {
            return null;
        }

        $url = is_string($report) ? $report : ($report->telegram_message_url ?? null);
        if (empty($url)) {
            return null;
        }

        $url = trim($url);

        // Pattern 1: https://t.me/c/<chat_id>/... (with optional topic and message id/ids)
        if (preg_match('#(?:https?://)?t\.me/c/(\d+)/+(.+)$#i', $url, $matches)) {
            $cleanChatId = $matches[1];
            $rest = explode('?', $matches[2])[0];
            $rest = explode('#', $rest)[0];
            $segments = array_values(array_filter(explode('/', $rest), fn($s) => $s !== ''));
            if (empty($segments)) {
                return null;
            }
            $lastSegment = end($segments);

            $ids = [];
            foreach (explode(',', $lastSegment) as $part) {
                $part = trim($part);
                if (is_numeric($part)) {
                    $ids[] = (int) $part;
                }
            }
            if (empty($ids)) {
                return null;
            }

            $chatId = '-100' . $cleanChatId;

            $defaultChatId = (string) (config('services.telegram.reports_chat_id') ?: config('services.telegram.chat_id'));
            if ($defaultChatId) {
                $cleanDefault = ltrim($defaultChatId, '-');
                if (str_starts_with($cleanDefault, '100')) {
                    $cleanDefault = substr($cleanDefault, 3);
                }
                if ($cleanDefault === $cleanChatId) {
                    $chatId = $defaultChatId;
                }
            }

            return [
                'chat_id' => $chatId,
                'message_id' => $ids[0],
                'message_ids' => $ids,
            ];
        }

        // Pattern 2: https://t.me/<channel_name>/... (public channels or supergroup usernames)
        if (preg_match('#(?:https?://)?t\.me/([a-zA-Z0-9_]+)/+(.+)$#i', $url, $matches) && strtolower($matches[1]) !== 'c') {
            $channel = '@' . $matches[1];
            $rest = explode('?', $matches[2])[0];
            $rest = explode('#', $rest)[0];
            $segments = array_values(array_filter(explode('/', $rest), fn($s) => $s !== ''));
            if (empty($segments)) {
                return null;
            }
            $lastSegment = end($segments);

            $ids = [];
            foreach (explode(',', $lastSegment) as $part) {
                $part = trim($part);
                if (is_numeric($part)) {
                    $ids[] = (int) $part;
                }
            }
            if (empty($ids)) {
                return null;
            }

            return [
                'chat_id' => $channel,
                'message_id' => $ids[0],
                'message_ids' => $ids,
            ];
        }

        return null;
    }

    public static function deleteTelegramMessageByUrl(?string $url, $reportId = 'unknown'): bool
    {
        if (empty($url)) {
            return false;
        }

        $identifiers = self::extractMessageIdentifiers($url);
        if (!$identifiers) {
            Log::info("deleteTelegramMessageByUrl: No telegram message identifiers found for URL: {$url}");
            return false;
        }

        $token = config('services.telegram.bot_token');
        if (!$token) {
            Log::warning("deleteTelegramMessageByUrl: Telegram Bot Token not set.");
            return false;
        }

        try {
            $chatId = $identifiers['chat_id'];
            $messageIds = !empty($identifiers['message_ids']) ? $identifiers['message_ids'] : [$identifiers['message_id']];
            $messageIds = array_values(array_unique(array_filter(array_map('intval', $messageIds))));

            if (empty($messageIds)) {
                return false;
            }

            // 1. Bulk delete if multiple message IDs exist (via deleteMessages Telegram Bot API)
            if (count($messageIds) > 1) {
                try {
                    $bulkRes = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/deleteMessages", [
                        'chat_id' => $chatId,
                        'message_ids' => $messageIds,
                    ]);

                    if ($bulkRes->successful()) {
                        Log::info("Bulk deleted telegram messages [" . implode(',', $messageIds) . "] in chat {$chatId} for report #{$reportId}");
                        return true;
                    }

                    $bulkBody = $bulkRes->body();
                    $bData = json_decode($bulkBody, true);
                    if (isset($bData['parameters']['migrate_to_chat_id'])) {
                        $newChatId = $bData['parameters']['migrate_to_chat_id'];
                        $bulkRes2 = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/deleteMessages", [
                            'chat_id' => $newChatId,
                            'message_ids' => $messageIds,
                        ]);
                        if ($bulkRes2->successful()) {
                            Log::info("Bulk deleted telegram messages [" . implode(',', $messageIds) . "] in migrated chat {$newChatId} for report #{$reportId}");
                            return true;
                        }
                    }
                } catch (\Throwable $e) {
                    Log::debug("Bulk deleteMessages failed, falling back to individual deleteMessage: " . $e->getMessage());
                }
            }

            // 2. Individual deleteMessage fallback
            $allSuccess = true;
            foreach ($messageIds as $messageId) {
                $response = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/deleteMessage", [
                    'chat_id' => $chatId,
                    'message_id' => $messageId,
                ]);

                if ($response->successful()) {
                    Log::info("Deleted telegram message {$messageId} in chat {$chatId} for report #{$reportId}");
                    continue;
                }

                $body = $response->body();
                $resData = json_decode($body, true);
                if (isset($resData['parameters']['migrate_to_chat_id'])) {
                    $newChatId = $resData['parameters']['migrate_to_chat_id'];
                    $response2 = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/deleteMessage", [
                        'chat_id' => $newChatId,
                        'message_id' => $messageId,
                    ]);
                    if ($response2->successful() || str_contains($response2->body(), 'message to delete not found')) {
                        continue;
                    }
                    $body = $response2->body();
                }

                if (str_contains($body, 'message to delete not found')) {
                    Log::info("Telegram message {$messageId} in chat {$chatId} was already deleted.");
                    continue;
                }

                Log::warning("Failed to delete telegram message {$messageId} in chat {$chatId}: {$body}");
                $allSuccess = false;
            }

            return $allSuccess;
        } catch (\Throwable $e) {
            Log::error("Telegram deleteTelegramMessageByUrl exception for report #{$reportId}: " . $e->getMessage());
            return false;
        }
    }

    public static function deleteReportNotification($report): bool
    {
        $primaryUrl = is_string($report) ? $report : ($report->telegram_message_url ?? null);
        $duplicateUrl = is_object($report) ? ($report->telegram_duplicate_message_url ?? null) : null;
        $reportId = is_object($report) ? ($report->id ?? 'unknown') : 'unknown';

        $hasAnyUrl = !empty($primaryUrl) || !empty($duplicateUrl);
        if (!$hasAnyUrl) {
            Log::info("deleteReportNotification: No telegram message identifiers found for report #{$reportId}");
            return false;
        }

        $allSuccess = true;
        if (!empty($primaryUrl)) {
            $ok = self::deleteTelegramMessageByUrl($primaryUrl, $reportId);
            if (!$ok) {
                $allSuccess = false;
            }
        }

        if (!empty($duplicateUrl)) {
            $ok = self::deleteTelegramMessageByUrl($duplicateUrl, $reportId);
            if (!$ok) {
                $allSuccess = false;
            }
        }

        return $allSuccess;
    }

    public static function updateTelegramMessageByUrl(?string $url, string $text, $reportId = 'unknown'): bool
    {
        if (empty($url)) {
            return false;
        }

        $identifiers = self::extractMessageIdentifiers($url);
        if (!$identifiers) {
            Log::info("updateTelegramMessageByUrl: No telegram message identifiers found for URL: {$url}");
            return false;
        }

        $token = config('services.telegram.bot_token');
        if (!$token) {
            Log::warning("updateTelegramMessageByUrl: Telegram Bot Token not set.");
            return false;
        }

        $chatId = $identifiers['chat_id'];
        $messageId = $identifiers['message_id'];
        $safeCaption = mb_strlen($text, 'UTF-8') > 1024 ? mb_substr(strip_tags($text), 0, 1020, 'UTF-8') . '...' : $text;

        try {
            // First attempt: editMessageCaption (for photo/document media messages)
            $response = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/editMessageCaption", [
                'chat_id' => $chatId,
                'message_id' => $messageId,
                'caption' => $safeCaption,
                'parse_mode' => 'HTML',
            ]);

            if ($response->successful()) {
                Log::info("Updated Telegram message caption for report #{$reportId} in chat {$chatId}");
                return true;
            }

            $body = $response->body();
            if (str_contains($body, 'message is not modified')) {
                return true;
            }

            $resData = json_decode($body, true);
            if (isset($resData['parameters']['migrate_to_chat_id'])) {
                $chatId = $resData['parameters']['migrate_to_chat_id'];
                $response = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/editMessageCaption", [
                    'chat_id' => $chatId,
                    'message_id' => $messageId,
                    'caption' => $safeCaption,
                    'parse_mode' => 'HTML',
                ]);
                if ($response->successful() || str_contains($response->body(), 'message is not modified')) {
                    return true;
                }
                $body = $response->body();
            }

            if (str_contains($body, 'can\'t parse entities') || str_contains($body, 'failed to find end tag')) {
                $retryCaption = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/editMessageCaption", [
                    'chat_id' => $chatId,
                    'message_id' => $messageId,
                    'caption' => strip_tags($safeCaption),
                ]);
                if ($retryCaption->successful() || str_contains($retryCaption->body(), 'message is not modified')) {
                    return true;
                }
            }

            // Second attempt: editMessageText (for plain text messages)
            $textResponse = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/editMessageText", [
                'chat_id' => $chatId,
                'message_id' => $messageId,
                'text' => $text,
                'parse_mode' => 'HTML',
            ]);

            if ($textResponse->successful() || str_contains($textResponse->body(), 'message is not modified')) {
                Log::info("Updated Telegram message text for report #{$reportId} in chat {$chatId}");
                return true;
            }

            $textBody = $textResponse->body();
            if (str_contains($textBody, 'can\'t parse entities') || str_contains($textBody, 'failed to find end tag')) {
                $retryText = self::httpClient(15)->post("https://api.telegram.org/bot{$token}/editMessageText", [
                    'chat_id' => $chatId,
                    'message_id' => $messageId,
                    'text' => strip_tags($text),
                ]);
                if ($retryText->successful() || str_contains($retryText->body(), 'message is not modified')) {
                    return true;
                }
            }

            Log::warning("Failed to update telegram message for report #{$reportId} in chat {$chatId}: Caption error: {$body} | Text error: {$textBody}");
            return false;
        } catch (\Throwable $e) {
            Log::error("Telegram updateTelegramMessageByUrl Exception for report #{$reportId} in chat {$chatId}: " . $e->getMessage());
            return false;
        }
    }

    public static function updateReportNotification($report, $lang = 'uz', $createdByName = null): bool
    {
        $primaryUrl = is_string($report) ? $report : ($report->telegram_message_url ?? null);
        $duplicateUrl = is_object($report) ? ($report->telegram_duplicate_message_url ?? null) : null;
        $reportId = is_object($report) ? ($report->id ?? 'unknown') : 'unknown';

        $hasAnyUrl = !empty($primaryUrl) || !empty($duplicateUrl);
        if (!$hasAnyUrl) {
            Log::info("updateReportNotification: No telegram message identifiers found for report #{$reportId}");
            return false;
        }

        if (is_object($report) && !$report->relationLoaded('project')) {
            $report->load('project');
        }

        $text = self::buildReportNotificationText($report, $lang, $createdByName, true);

        $allSuccess = true;
        if (!empty($primaryUrl)) {
            $ok = self::updateTelegramMessageByUrl($primaryUrl, $text, $reportId);
            if (!$ok) {
                $allSuccess = false;
            }
        }

        if (!empty($duplicateUrl)) {
            $ok = self::updateTelegramMessageByUrl($duplicateUrl, $text, $reportId);
            if (!$ok) {
                $allSuccess = false;
            }
        }

        return $allSuccess;
    }

    public static function sendSubmissionNotification($integration, $data, $lang = 'uz', $newlyFilledKeys = null)
    {
        $destinations = self::resolveSubmissionDestinations($integration);
        $token = config('services.telegram.bot_token');

        if (!$token || empty($destinations)) {
            Log::info("Telegram Bot Token or Chat ID not set for submissions.");
            return false;
        }

        if (is_array($newlyFilledKeys) && count($newlyFilledKeys) === 0) {
            Log::info("Telegram sendSubmissionNotification: no new/updated slots to send for integration #{$integration->id}.");
            return false;
        }

        $locales = [
            'ru' => [
                'submission_title' => '📢 <b>Выполнение работы блогером!</b>',
                'project' => '📁 <b>Проект:</b>',
                'blogger' => '👤 <b>Блогер:</b>',
                'slot_number' => 'Слот',
                'total_purchased' => '📊 <b>Количество купленных слотов:</b>',
                'remaining_slots' => '⏳ <b>Оставшиеся слоты:</b>',
            ],
            'en' => [
                'submission_title' => '📢 <b>Work Performed by Blogger!</b>',
                'project' => '📁 <b>Project:</b>',
                'blogger' => '👤 <b>Blogger:</b>',
                'slot_number' => 'Slot',
                'total_purchased' => '📊 <b>Total Purchased Slots:</b>',
                'remaining_slots' => '⏳ <b>Remaining Slots:</b>',
            ],
            'uz' => [
                'submission_title' => '📢 <b>Blogger ishni bajardi!</b>',
                'project' => '📁 <b>Loyiha:</b>',
                'blogger' => '👤 <b>Blogger:</b>',
                'slot_number' => 'Slot',
                'total_purchased' => '📊 <b>Sotib olingan slotlar soni:</b>',
                'remaining_slots' => '⏳ <b>Qolgan slotlar:</b>',
            ]
        ];

        $l = isset($locales[$lang]) ? $lang : 'uz';
        $t = $locales[$l];

        $blogger = $integration->blogger_name;
        $platform = $integration->platform;
        $totalSlots = max(1, (int) ($integration->slots_count ?? 1));

        // Filter strictly to real slot_X keys so metadata keys never inflate filled count
        $filledSlots = collect($data)->filter(function ($val, $key) {
            return preg_match('/^slot_\d+$/', (string) $key) && is_string($val) && trim($val) !== '';
        });

        $filledCount = $filledSlots->count();
        $remaining = max(0, $totalSlots - $filledCount);
        $slotsConfigArr = is_array($integration->slots_config) ? $integration->slots_config : [];
        $anySent = false;

        // Loop over each newly filled/updated slot and send it as a separate message
        foreach ($filledSlots as $key => $link) {
            if ($newlyFilledKeys !== null && !in_array($key, $newlyFilledKeys, true)) {
                continue;
            }
            $slotNumber = str_replace('slot_', '', (string) $key);
            $slotNumInt = (int) $slotNumber;

            // Resolve slot config for platform name safely by explicit 'slot' key first, then index
            $slotConfig = collect($slotsConfigArr)->firstWhere('slot', $slotNumInt)
                ?? ($slotsConfigArr[$slotNumInt - 1] ?? null);
            $slotPlatform = $slotConfig['platform'] ?? $platform;

            $isScreenshot = preg_match('/^data:(\w+\/[\w.+-]+);base64,(.+)$/', $link, $matches);

            $projectName = $integration->project?->name;

            $text = "{$t['submission_title']}\n\n";
            if ($projectName) {
                $text .= "{$t['project']} " . self::escape($projectName) . "\n";
            }
            $bloggerLine = self::escape($blogger);
            if (!empty($integration->blogger_page_link)) {
                $bloggerLine .= " - " . self::escape($integration->blogger_page_link);
            }
            $text .= "{$t['blogger']} {$bloggerLine}\n";

            if ($isScreenshot) {
                $text .= "  • <b>{$t['slot_number']} #{$slotNumber} (" . self::escape($slotPlatform) . "):</b> [Screenshot Proof] 🖼️\n\n";
            } else {
                $text .= "  • <b>{$t['slot_number']} #{$slotNumber} (" . self::escape($slotPlatform) . "):</b> " . self::escape($link) . "\n\n";
            }

            $text .= "{$t['total_purchased']} {$totalSlots}\n";
            $text .= "{$t['remaining_slots']} {$remaining}\n";

            foreach ($destinations as $dest) {
                $chatId = (string) $dest['chat_id'];
                $threadId = $dest['thread_id'];
                $isPrimary = $dest['is_primary'] ?? false;

                try {
                    $responseJson = null;
                    $effectiveChatId = $chatId;
                    $effectiveThreadId = $threadId;

                    if ($isScreenshot) {
                        $mimeType = strtolower($matches[1] ?? 'image/jpeg');
                        $ext = str_contains($mimeType, 'png') ? 'png' : (str_contains($mimeType, 'webp') ? 'webp' : 'jpg');
                        $binaryData = base64_decode($matches[2]);
                        $photoResult = self::sendPhotoWithRetries(
                            $token,
                            $chatId,
                            $threadId,
                            $binaryData ?: '',
                            "screenshot_{$slotNumber}.{$ext}",
                            $mimeType,
                            $text
                        );
                        $responseJson = $photoResult['response'];
                        $effectiveChatId = $photoResult['chat_id'];
                        $effectiveThreadId = $photoResult['thread_id'];

                        if (!$responseJson) {
                            Log::error("Telegram sendPhoto failed for submission {$key}, falling back to sendMessage");
                            $responseJson = self::sendMessage($effectiveChatId, $text, $effectiveThreadId);
                        }
                    } else {
                        $options = [];
                        $cleanLink = trim($link);
                        $targetUrl = $cleanLink;
                        if (!preg_match('~^https?://~i', $targetUrl)) {
                            $targetUrl = 'https://' . $targetUrl;
                        }
                        if (filter_var($targetUrl, FILTER_VALIDATE_URL)) {
                            $options['link_preview_options'] = [
                                'url' => $targetUrl,
                                'prefer_large_media' => true,
                            ];
                        }

                        $responseJson = self::sendMessage($chatId, $text, $threadId, $options);
                    }

                    if ($responseJson) {
                        $anySent = true;
                        $tgMessageUrl = self::buildTelegramMessageUrl($responseJson, $effectiveChatId, $effectiveThreadId);
                        if ($tgMessageUrl) {
                            $urlField = $isPrimary ? "{$key}_tg_url" : "{$key}_duplicate_tg_url";
                            try {
                                $sub = \App\Models\BloggerSubmission::where('integration_id', $integration->id)->first();
                                if ($sub) {
                                    $subData = $sub->data ?? [];
                                    $subData[$urlField] = $tgMessageUrl;
                                    $sub->updateQuietly(['data' => $subData]);
                                    Log::info("Saved {$urlField} for {$key}: {$tgMessageUrl}");
                                }
                            } catch (\Throwable $ex) {
                                Log::error("Failed to save {$urlField} to submission: " . $ex->getMessage());
                            }
                        }
                        if (!$isPrimary) {
                            Log::info("Sent duplicate submission notification for {$key} to project chat {$effectiveChatId}");
                        }
                    } else {
                        Log::warning("Failed to deliver submission notification for {$key} to chat {$chatId}");
                    }
                } catch (\Throwable $exDest) {
                    Log::error("Error sending submission notification for {$key} to chat {$chatId}: " . $exDest->getMessage());
                }
            }
        }

        return $anySent;
    }

    public static function sendRequisitesNotification($integration, $requisites, $lang = 'uz')
    {
        $financiers = self::resolveVerifiedFinanciers();
        if ($financiers->isEmpty()) {
            Log::warning("No bot-verified financier (role=financier with linked telegram_id) found for integration #INT-{$integration->id}; DM skipped.");
            return false;
        }

        if ($integration && is_object($integration) && method_exists($integration, 'loadMissing')) {
            $integration->loadMissing('project');
        }

        $projectName = $integration->project?->name ?? ($requisites['projectName'] ?? '');
        $bloggerName = self::escape((string) ($integration->blogger_name ?? $requisites['bloggerName'] ?? '—'));
        $recipientDisplay = self::escape((string) ($requisites['recipientName'] ?: ($requisites['fullName'] ?? ($integration->blogger_name ?? '—'))));
        $fullName = self::escape((string) ($requisites['fullName'] ?? '—'));
        $cardFormatted = self::formatCardForTelegram((string) ($requisites['cardNumberOrIban'] ?? '—'));
        $taxStatus = ($requisites['taxStatus'] ?? '') === 'contract' ? 'Договор (самозанятый/ИП)' : 'Прямой перевод на карту';
        $phone = self::escape((string) ($requisites['phone'] ?? ''));

        $amountDue = self::getIntegrationAmountDue($integration);
        $currency = strtoupper((string) ($integration->currency ?: 'UZS'));
        $totalAmount = (float) ($integration->total_amount ?? 0);
        $paidAmount = (float) ($integration->paid_amount ?? 0);
        $purpose = self::buildIntegrationPaymentPurpose($integration);

        $text = "💳 <b>Получены реквизиты — интеграция к оплате (#INT-{$integration->id})</b>\n\n";
        if (!empty($projectName)) {
            $text .= "📁 <b>Проект:</b> " . self::escape((string) $projectName) . "\n";
        }
        $text .= "👤 <b>Кому:</b> {$recipientDisplay} ({$bloggerName})\n";
        $text .= "💳 <b>Карта / Счёт (нажмите для копирования):</b> {$cardFormatted}\n";
        $text .= "💰 <b>Сумма к оплате:</b> " . number_format($amountDue, 0, '.', ' ') . " {$currency}";
        if ($paidAmount > 0 && $totalAmount > $paidAmount) {
            $text .= " (всего " . number_format($totalAmount, 0, '.', ' ') . ", оплачено " . number_format($paidAmount, 0, '.', ' ') . ")";
        }
        $text .= "\n";
        $text .= "🎯 <b>Цель:</b> " . self::escape($purpose) . "\n";
        $text .= "📝 <b>Формат:</b> {$taxStatus}\n";
        if ($fullName !== '—' && $fullName !== $recipientDisplay) {
            $text .= "📋 <b>ФИО:</b> {$fullName}\n";
        }
        if (!empty($requisites['pinflOrTin'])) {
            $text .= "🆔 <b>ПИНФЛ / ИНН:</b> <code>" . self::escape((string) $requisites['pinflOrTin']) . "</code>\n";
        }
        if (!empty($requisites['passportSeriesNumber'])) {
            $text .= "📄 <b>Паспорт:</b> <code>" . self::escape((string) $requisites['passportSeriesNumber']) . "</code>\n";
        }
        if ($phone !== '') {
            $text .= "📞 <b>Телефон:</b> {$phone}\n";
        }
        if (!empty($requisites['telegramHandle'])) {
            $handle = ltrim((string) $requisites['telegramHandle'], '@');
            $text .= "✈️ <b>Telegram:</b> @" . self::escape($handle) . "\n";
        }
        if (!empty($requisites['bankName'])) {
            $text .= "🏦 <b>Банк:</b> " . self::escape((string) $requisites['bankName']) . "\n";
        }
        if (!empty($requisites['mfo'])) {
            $text .= "🏛 <b>МФО:</b> <code>" . self::escape((string) $requisites['mfo']) . "</code>\n";
        }
        if (!empty($requisites['bankInn'])) {
            $text .= "🏢 <b>ИНН банка:</b> <code>" . self::escape((string) $requisites['bankInn']) . "</code>\n";
        }
        if (!empty($requisites['transitAccount'])) {
            $text .= "🔢 <b>Транзитный счёт:</b> <code>" . self::escape((string) $requisites['transitAccount']) . "</code>\n";
        }
        if (!empty($requisites['registrationAddress'])) {
            $text .= "📍 <b>Адрес:</b> " . self::escape((string) $requisites['registrationAddress']) . "\n";
        }
        $text .= self::formatIntegrationCommentsForTelegram($integration);
        if (!empty($integration->created_by)) {
            $text .= "✍️ <b>Менеджер:</b> " . self::escape((string) $integration->created_by) . "\n";
        }

        $text .= "\n📷 <i>Чтобы отметить «Оплачено», сначала отправьте фото чека (ответом на это сообщение).</i>";

        // Parse passport front and back scans
        $scans = [];
        $rawScans = [
            ['data' => $requisites['passportFrontScan'] ?? null, 'filename' => 'passport_front', 'label' => 'Паспорт (лицевая сторона)'],
            ['data' => $requisites['passportBackScan'] ?? null, 'filename' => 'passport_back', 'label' => 'Паспорт (обратная сторона)'],
        ];

        foreach ($rawScans as $scanItem) {
            $raw = $scanItem['data'];
            if (!empty($raw) && is_string($raw)) {
                if (preg_match('/^data:(\w+\/[\w\.\-]+);base64,(.+)$/', $raw, $matches)) {
                    $mime = strtolower($matches[1]);
                    $binary = base64_decode($matches[2]);
                    $ext = str_contains($mime, 'pdf') ? 'pdf' : (str_contains($mime, 'png') ? 'png' : 'jpg');
                    $scans[] = [
                        'mime' => $mime,
                        'binary' => $binary,
                        'isPdf' => str_contains($mime, 'pdf'),
                        'filename' => $scanItem['filename'] . '.' . $ext,
                        'label' => $scanItem['label'],
                    ];
                } elseif (strlen($raw) > 50 && !str_starts_with($raw, 'http')) {
                    $binary = base64_decode($raw);
                    if ($binary !== false) {
                        $scans[] = [
                            'mime' => 'image/jpeg',
                            'binary' => $binary,
                            'isPdf' => false,
                            'filename' => $scanItem['filename'] . '.jpg',
                            'label' => $scanItem['label'],
                        ];
                    }
                }
            }
        }

        $keyboard = [
            [
                ['text' => '✅ Оплачено', 'callback_data' => "int_paid:{$integration->id}"],
                ['text' => '✏️ Изменить сумму', 'callback_data' => "int_amt:{$integration->id}"],
            ],
        ];
        if ($appUrl = self::buildAppUrl('financier_workspace')) {
            $keyboard[] = [
                ['text' => '🔗 Кабинет финансиста', 'url' => $appUrl],
            ];
        }
        $options = ['reply_markup' => ['inline_keyboard' => $keyboard]];

        $token = config('services.telegram.bot_token');
        $anySent = false;

        foreach ($financiers as $financier) {
            $chatId = (string) $financier->telegram_id;
            $res = self::sendMessage($chatId, $text, null, $options);
            if ($res) {
                $anySent = true;
                $sentMsgId = (int) ($res['result']['message_id'] ?? 0);
                if ($sentMsgId > 0) {
                    self::registerTargetNotificationMessage('integration', (int) $integration->id, $chatId, $sentMsgId);
                }

                if (!empty($scans) && $token) {
                    foreach ($scans as $s) {
                        try {
                            $endpoint = $s['isPdf'] ? 'sendDocument' : 'sendPhoto';
                            $field = $s['isPdf'] ? 'document' : 'photo';
                            $fileParams = [
                                'chat_id' => $chatId,
                                'caption' => "📄 {$s['label']} (#INT-{$integration->id})",
                            ];
                            if ($sentMsgId > 0) {
                                $fileParams['reply_to_message_id'] = $sentMsgId;
                            }
                            self::httpClient(20)->attach($field, $s['binary'], $s['filename'])
                                ->post("https://api.telegram.org/bot{$token}/{$endpoint}", $fileParams);
                        } catch (\Throwable $e) {
                            Log::warning('Failed to send passport scan to financier DM: ' . $e->getMessage());
                        }
                    }
                }
            }
        }

        return $anySent;
    }

    public static function getBotInfo(): ?array
    {
        $token = config('services.telegram.bot_token');
        if (!$token)
            return null;

        $cached = \Illuminate\Support\Facades\Cache::get('telegram_bot_info');
        if (is_array($cached) && !empty($cached['username'])) {
            return $cached;
        }

        try {
            $res = self::httpClient(6)->get("https://api.telegram.org/bot{$token}/getMe");
            if ($res->successful() && !empty($res['result']) && is_array($res['result'])) {
                \Illuminate\Support\Facades\Cache::put('telegram_bot_info', $res['result'], 86400);
                return $res['result'];
            }
        } catch (\Throwable $e) {
            Log::warning('Telegram getMe error: ' . $e->getMessage());
        }

        return null;
    }

    public static function getBotUsername(): ?string
    {
        $info = self::getBotInfo();
        return $info['username'] ?? null;
    }

    public static function getBloggerChatUrl($integrationId, $token = null): string
    {
        $botUsername = self::getBotUsername() ?? 'bot';
        $payload = $integrationId ? "deal_{$integrationId}" : ($token ? "token_{$token}" : '');
        return "https://t.me/{$botUsername}" . ($payload ? "?start={$payload}" : '');
    }

    /**
     * Resolve the public HTTPS webhook URL for Telegram Bot API, returning null for local/private hosts.
     */
    public static function resolveExpectedWebhookUrl(?string $overrideUrl = null, ?string $requestOrigin = null): ?string
    {
        $candidates = $overrideUrl
            ? [['url' => $overrideUrl, 'allowLocal' => true]]
            : [
                ['url' => config('services.telegram.webhook_url'), 'allowLocal' => false],
                ['url' => config('app.url'), 'allowLocal' => false],
                ['url' => $requestOrigin, 'allowLocal' => false],
            ];

        foreach ($candidates as $candidate) {
            $raw = trim((string) ($candidate['url'] ?? ''));
            if ($raw === '') {
                continue;
            }

            if (!preg_match('#^https?://#i', $raw)) {
                $raw = 'https://' . ltrim($raw, '/');
            }

            $parsed = parse_url($raw);
            $host = strtolower((string) ($parsed['host'] ?? ''));
            $isLocalOrIp = $host === ''
                || $host === 'localhost'
                || $host === '127.0.0.1'
                || $host === '::1'
                || str_ends_with($host, '.localhost')
                || str_ends_with($host, '.local')
                || str_ends_with($host, '.test')
                || filter_var($host, FILTER_VALIDATE_IP) !== false;

            if ($isLocalOrIp && !$candidate['allowLocal']) {
                continue;
            }

            $webhookUrl = rtrim($raw, '/');
            if (!str_ends_with($webhookUrl, '/api/telegram/webhook')) {
                $webhookUrl .= '/api/telegram/webhook';
            }

            if (str_starts_with($webhookUrl, 'http://') && !app()->environment('local')) {
                $webhookUrl = 'https://' . substr($webhookUrl, 7);
            }

            return $webhookUrl;
        }

        return null;
    }

    public static function setWebhook($webhookUrl): array
    {
        $token = config('services.telegram.bot_token');
        if (!$token) {
            return ['ok' => false, 'description' => 'Bot token not set'];
        }
        try {
            $res = self::httpClient(10)->post("https://api.telegram.org/bot{$token}/setWebhook", [
                'url' => $webhookUrl,
                'allowed_updates' => ['message', 'edited_message', 'callback_query'],
            ]);
            $json = $res->json() ?? ['ok' => false, 'description' => 'Invalid JSON'];
            if (!empty($json['ok'])) {
                \Illuminate\Support\Facades\Cache::forget('tg_webhook_url_check');
                \Illuminate\Support\Facades\Cache::forget('tg_local_webhook_url_check');
            }
            return $json;
        } catch (\Throwable $e) {
            return ['ok' => false, 'description' => $e->getMessage()];
        }
    }

    public static function getWebhookInfo(): array
    {
        $token = config('services.telegram.bot_token');
        if (!$token) {
            return ['ok' => false, 'description' => 'Bot token not set'];
        }
        try {
            $res = Http::get("https://api.telegram.org/bot{$token}/getWebhookInfo");
            return $res->json() ?? ['ok' => false, 'description' => 'Invalid JSON'];
        } catch (\Throwable $e) {
            return ['ok' => false, 'description' => $e->getMessage()];
        }
    }

    public static function answerCallbackQuery(string $callbackQueryId, string $text = '', bool $showAlert = false): bool
    {
        $token = config('services.telegram.bot_token');
        if (!$token || $callbackQueryId === '') {
            return false;
        }
        try {
            $res = self::httpClient(8)->post("https://api.telegram.org/bot{$token}/answerCallbackQuery", [
                'callback_query_id' => $callbackQueryId,
                'text' => $text,
                'show_alert' => $showAlert,
            ]);
            return $res->successful();
        } catch (\Throwable $e) {
            Log::warning('Telegram answerCallbackQuery error: ' . $e->getMessage());
            return false;
        }
    }

    public static function editMessageText($chatId, int $messageId, string $text, array $options = []): bool
    {
        $token = config('services.telegram.bot_token');
        if (!$token || !$chatId || $messageId <= 0) {
            return false;
        }

        $params = [
            'chat_id' => $chatId,
            'message_id' => $messageId,
            'text' => $text,
            'parse_mode' => 'HTML',
        ];
        if (!empty($options['reply_markup'])) {
            $params['reply_markup'] = is_string($options['reply_markup'])
                ? $options['reply_markup']
                : json_encode($options['reply_markup'], JSON_UNESCAPED_UNICODE);
        }

        try {
            $res = self::httpClient(10)->post("https://api.telegram.org/bot{$token}/editMessageText", $params);
            if ($res->successful() || str_contains($res->body(), 'message is not modified')) {
                return true;
            }

            $body = $res->body();
            if (str_contains($body, 'can\'t parse entities') || str_contains($body, 'failed to find end tag')) {
                $plainParams = $params;
                $plainParams['text'] = strip_tags($text);
                unset($plainParams['parse_mode']);
                $retry = self::httpClient(10)->post("https://api.telegram.org/bot{$token}/editMessageText", $plainParams);
                if ($retry->successful() || str_contains($retry->body(), 'message is not modified')) {
                    return true;
                }
            }

            Log::warning("Telegram editMessageText failed for chat {$chatId} msg {$messageId}: {$body}");
            return false;
        } catch (\Throwable $e) {
            Log::warning("Telegram editMessageText exception for chat {$chatId} msg {$messageId}: " . $e->getMessage());
            return false;
        }
    }

    public static function clearMessageInlineKeyboard($chatId, $messageId): bool
    {
        $token = config('services.telegram.bot_token');
        if (!$token || !$chatId || !$messageId) {
            return false;
        }
        try {
            $res = self::httpClient(8)->post("https://api.telegram.org/bot{$token}/editMessageReplyMarkup", [
                'chat_id' => $chatId,
                'message_id' => $messageId,
                'reply_markup' => json_encode(['inline_keyboard' => []]),
            ]);
            return $res->successful();
        } catch (\Throwable $e) {
            return false;
        }
    }

    public static function fetchUpdates(int $offset = 0, int $limit = 20): array
    {
        $token = config('services.telegram.bot_token');
        if (!$token) {
            return ['ok' => false, 'description' => 'Bot token not set'];
        }
        try {
            $res = self::httpClient(6)->get("https://api.telegram.org/bot{$token}/getUpdates", [
                'offset' => $offset,
                'limit' => $limit,
                'timeout' => 0,
                'allowed_updates' => json_encode(['message', 'callback_query']),
            ]);
            return $res->json() ?? ['ok' => false, 'description' => 'Invalid JSON'];
        } catch (\Throwable $e) {
            return ['ok' => false, 'description' => $e->getMessage()];
        }
    }

    /**
     * Find all Financier users who have already verified & linked their Telegram account via the bot.
     *
     * @return \Illuminate\Support\Collection<int, \App\Models\User>
     */
    protected static function resolveVerifiedFinanciers()
    {
        return \App\Models\User::query()
            ->where('role', \App\Enums\UserRole::Financier->value)
            ->whereNotNull('telegram_id')
            ->where('telegram_id', '!=', '')
            ->get()
            ->unique('telegram_id')
            ->values();
    }

    protected static function buildAppUrl(string $page = 'other_payment_orders'): ?string
    {
        $baseUrl = rtrim((string) config('app.url', ''), '/');
        if ($baseUrl !== '' && str_starts_with(strtolower($baseUrl), 'https://') && !str_contains(strtolower($baseUrl), 'localhost')) {
            return $baseUrl . '/?page=' . $page;
        }
        return 'https://tezi.uz/?page=' . $page;
    }

    protected static function buildPaymentOrdersAppUrl(): ?string
    {
        return self::buildAppUrl('other_payment_orders');
    }

    public static function buildIntegrationPaymentPurpose($integration): string
    {
        if ($integration && is_object($integration) && method_exists($integration, 'loadMissing')) {
            $integration->loadMissing('project');
        }
        $blogger = trim((string) ($integration->blogger_name ?? 'Блогер'));
        $platform = trim((string) ($integration->platform ?? ''));
        $slots = (int) ($integration->slots_count ?? 1);
        $projectName = trim((string) ($integration->project?->name ?? ''));
        $total = (float) ($integration->total_amount ?? 0);
        if ($total <= 0) {
            $total = (float) ($integration->price_per_slot ?? 0) * max(1, $slots);
        }
        $paid = (float) ($integration->paid_amount ?? 0);
        $paymentKind = ($paid > 0 && $total > $paid) ? 'Доплата остатка за интеграцию' : 'Оплата интеграции';

        $details = array_filter([
            $platform !== '' ? $platform : null,
            $slots > 0 ? "{$slots} сл." : null,
            $projectName !== '' ? "проект «{$projectName}»" : null,
        ]);

        return "{$paymentKind}: {$blogger}" . (!empty($details) ? ' (' . implode(', ', $details) . ')' : '');
    }

    public static function getIntegrationAmountDue($integration): float
    {
        $total = (float) ($integration->total_amount ?? 0);
        if ($total <= 0) {
            $total = (float) ($integration->price_per_slot ?? 0) * max(1, (int) ($integration->slots_count ?? 1));
        }
        if ($total <= 0) {
            return 0.0;
        }
        $paid = max(0.0, (float) ($integration->paid_amount ?? 0));
        return max(0.0, round($total - $paid, 2));
    }

    public static function extractIntegrationComments($integration): array
    {
        if (!$integration) {
            return [];
        }

        $raw = is_object($integration)
            ? ($integration->comments ?? null)
            : (is_array($integration) ? ($integration['comments'] ?? null) : null);

        if ($raw === null && is_object($integration) && method_exists($integration, 'getRawOriginal')) {
            $rawOriginal = $integration->getRawOriginal('comments');
            if (is_string($rawOriginal)) {
                $trimmedOriginal = trim($rawOriginal);
                if ($trimmedOriginal !== '' && !in_array(strtolower($trimmedOriginal), ['null', '[]', '""'], true)) {
                    $decoded = json_decode($trimmedOriginal, true);
                    $raw = (json_last_error() === JSON_ERROR_NONE) ? $decoded : $trimmedOriginal;
                }
            }
        }

        if (is_int($raw) || is_float($raw)) {
            return [(string) $raw];
        }

        if (is_string($raw)) {
            $trimmed = trim($raw);
            if ($trimmed === '') {
                return [];
            }
            $decoded = json_decode($trimmed, true);
            if (json_last_error() === JSON_ERROR_NONE && (is_array($decoded) || is_string($decoded))) {
                $raw = $decoded;
            } else {
                return [$trimmed];
            }
        }

        if (is_string($raw)) {
            $trimmed = trim($raw);
            return $trimmed !== '' ? [$trimmed] : [];
        }

        if (!is_array($raw) || empty($raw)) {
            return [];
        }

        if (array_key_exists('text', $raw) && !array_is_list($raw)) {
            $raw = [$raw];
        }

        $comments = [];
        foreach ($raw as $item) {
            $text = null;
            if (is_array($item) && array_key_exists('text', $item) && is_scalar($item['text']) && !is_bool($item['text'])) {
                $text = trim((string) $item['text']);
            } elseif (is_object($item) && isset($item->text) && is_scalar($item->text) && !is_bool($item->text)) {
                $text = trim((string) $item->text);
            } elseif (is_scalar($item) && !is_bool($item)) {
                $text = trim((string) $item);
            }

            if ($text !== null && $text !== '') {
                $comments[] = $text;
            }
        }

        return $comments;
    }

    public static function formatIntegrationCommentsForTelegram($integration, int $maxLength = 800): string
    {
        $comments = self::extractIntegrationComments($integration);
        if (empty($comments)) {
            return '';
        }

        if (count($comments) === 1) {
            $text = $comments[0];
            if (mb_strlen($text, 'UTF-8') > $maxLength) {
                $text = rtrim(mb_substr($text, 0, max(1, $maxLength - 1), 'UTF-8')) . '…';
            }
            return "💬 <b>Комментарий:</b> " . self::escape($text) . "\n";
        }

        $lines = [];
        $usedLength = 0;
        for ($i = count($comments) - 1; $i >= 0; $i--) {
            $text = $comments[$i];
            $remaining = $maxLength - $usedLength;
            if ($remaining <= 0) {
                break;
            }
            if (mb_strlen($text, 'UTF-8') > $remaining) {
                if (empty($lines)) {
                    $text = rtrim(mb_substr($text, 0, max(1, $remaining - 1), 'UTF-8')) . '…';
                } else {
                    break;
                }
            }
            array_unshift($lines, '• ' . self::escape($text));
            $usedLength += mb_strlen($text, 'UTF-8') + 3;
        }

        return "💬 <b>Комментарии:</b>\n" . implode("\n", $lines) . "\n";
    }

    public static function registerTargetNotificationMessage(string $type, int $targetId, string $chatId, int $messageId): void
    {
        if ($targetId <= 0 || $chatId === '' || $messageId <= 0) {
            return;
        }
        \Illuminate\Support\Facades\Cache::put("tg_target_msg:{$chatId}:{$messageId}", [
            'type' => $type,
            'id' => $targetId,
        ], now()->addDays(14));
        if ($type === 'order') {
            \Illuminate\Support\Facades\Cache::put("tg_order_msg:{$chatId}:{$messageId}", $targetId, now()->addDays(14));
        }

        $listKey = "tg_target_msg_list:{$type}:{$targetId}";
        $list = \Illuminate\Support\Facades\Cache::get($listKey, []);
        if (!is_array($list)) {
            $list = [];
        }
        $list[] = ['chat_id' => $chatId, 'message_id' => $messageId];
        if (count($list) > 50) {
            $list = array_slice($list, -50);
        }
        \Illuminate\Support\Facades\Cache::put($listKey, $list, now()->addDays(14));
    }

    public static function clearTargetNotificationKeyboards(string $type, int $targetId): void
    {
        $list = \Illuminate\Support\Facades\Cache::pull("tg_target_msg_list:{$type}:{$targetId}", []);
        if (is_array($list)) {
            foreach ($list as $entry) {
                $cId = (string) ($entry['chat_id'] ?? '');
                $mId = (int) ($entry['message_id'] ?? 0);
                if ($cId !== '' && $mId > 0) {
                    self::clearMessageInlineKeyboard($cId, $mId);
                }
            }
        }
        if ($type === 'order') {
            \Illuminate\Support\Facades\Cache::forget("tg_order_card_msgs:{$targetId}");
            $legacyList = \Illuminate\Support\Facades\Cache::pull("tg_order_msg_list:{$targetId}", []);
            if (is_array($legacyList)) {
                foreach ($legacyList as $entry) {
                    $cId = (string) ($entry['chat_id'] ?? '');
                    $mId = (int) ($entry['message_id'] ?? 0);
                    if ($cId !== '' && $mId > 0) {
                        self::clearMessageInlineKeyboard($cId, $mId);
                    }
                }
            }
        }
    }

    public static function sendOneTimePaymentNotification($payment, string $lang = 'ru'): bool
    {
        $financiers = self::resolveVerifiedFinanciers();
        if ($financiers->isEmpty()) {
            Log::info("No bot-verified financier found for one-time payment #OTP-{$payment->id}; group delivery disabled.");
            return false;
        }

        $recipient = self::escape((string) ($payment->recipient ?? '—'));
        $cardFormatted = self::formatCardForTelegram((string) ($payment->card_or_requisites ?? '—'));
        $purpose = self::escape((string) ($payment->purpose ?? '—'));

        $text = "💸 <b>Одноразовый платёж (#OTP-{$payment->id})</b>\n\n"
            . "👤 <b>Кому:</b> {$recipient}\n"
            . "💳 <b>Карта / Реквизиты:</b> {$cardFormatted}\n"
            . "🎯 <b>Цель:</b> {$purpose}\n";

        if (!empty($payment->created_by)) {
            $text .= "✍️ <b>Отправил:</b> " . self::escape((string) $payment->created_by) . "\n";
        }

        $keyboard = [
            [
                ['text' => '✅ Оплачено', 'callback_data' => "otp_paid:{$payment->id}"],
            ],
        ];
        if ($appUrl = self::buildPaymentOrdersAppUrl()) {
            $keyboard[] = [
                ['text' => '🔗 Открыть в Tezi.uz', 'url' => $appUrl],
            ];
        }

        $options = [
            'reply_markup' => ['inline_keyboard' => $keyboard],
        ];

        $anySent = false;
        foreach ($financiers as $financier) {
            if (self::sendMessage((string) $financier->telegram_id, $text, null, $options)) {
                $anySent = true;
            }
        }

        return $anySent;
    }

    public static function registerOrderNotificationMessage(int $orderId, string $chatId, int $messageId): void
    {
        self::registerTargetNotificationMessage('order', $orderId, $chatId, $messageId);
    }

    public static function clearOrderNotificationKeyboards(int $orderId): void
    {
        self::clearTargetNotificationKeyboards('order', $orderId);
    }

    public static function sendIntegrationPaidNotification($integration, $report, string $actorName): bool
    {
        $financiers = self::resolveVerifiedFinanciers();
        $requisites = is_array($integration->requisites) ? $integration->requisites : [];
        if (empty($requisites)) {
            $reqModel = \App\Models\BloggerRequisite::where('integration_id', $integration->id)->first();
            if ($reqModel) {
                $requisites = [
                    'recipientName' => $reqModel->recipient_name ?: $reqModel->full_name,
                    'fullName' => $reqModel->full_name,
                    'cardNumberOrIban' => $reqModel->card_number_or_iban,
                ];
            }
        }

        $recipient = self::escape((string) ($requisites['recipientName'] ?? $requisites['fullName'] ?? $integration->blogger_name ?? '—'));
        $cardFormatted = self::formatCardForTelegram((string) ($requisites['cardNumberOrIban'] ?? '—'));
        $paidNow = (float) ($report->paid_amount ?? self::getIntegrationAmountDue($integration));
        $commission = (float) ($report->commission ?? 0);
        $currency = strtoupper((string) ($integration->currency ?: 'UZS'));
        $purpose = self::escape(self::buildIntegrationPaymentPurpose($integration));

        $text = "✅ <b>Интеграция оплачена (#INT-{$integration->id})</b>\n\n"
            . "👤 <b>Кому:</b> {$recipient} (" . self::escape((string) $integration->blogger_name) . ")\n"
            . "💳 <b>На карту / счёт:</b> {$cardFormatted}\n"
            . "💰 <b>Сумма:</b> " . number_format($paidNow, 0, '.', ' ') . " {$currency}\n"
            . ($commission > 0 ? "🏦 <b>В т.ч. комиссия банка:</b> " . number_format($commission, 0, '.', ' ') . " {$currency}\n" : '')
            . "🎯 <b>Цель:</b> {$purpose}\n"
            . self::formatIntegrationCommentsForTelegram($integration)
            . "✅ <b>Оплатил:</b> " . self::escape($actorName) . "\n"
            . "📊 <b>Отчёт создан и этап переведён в «Оплачено / В работе»</b>";

        $anySent = false;
        foreach ($financiers as $financier) {
            if (self::sendMessage((string) $financier->telegram_id, $text)) {
                $anySent = true;
            }
        }

        // Notify creator/manager in DM if they are verified in Telegram and not already a financier
        $creatorName = trim((string) ($integration->created_by ?? ''));
        if ($creatorName !== '') {
            $lower = mb_strtolower($creatorName);
            $creator = \App\Models\User::query()
                ->whereNotNull('telegram_id')
                ->where('telegram_id', '!=', '')
                ->where(function ($q) use ($lower) {
                    $q->whereRaw('LOWER(name) = ?', [$lower])
                        ->orWhereRaw('LOWER(email) = ?', [$lower]);
                })
                ->first();
            if ($creator && $creator->role !== \App\Enums\UserRole::Financier && !empty($creator->telegram_id)) {
                self::sendMessage((string) $creator->telegram_id, $text);
            }
        }

        return $anySent;
    }

    public static function downloadPhotoAsDataUri(string $fileId): ?string
    {
        $token = config('services.telegram.bot_token');
        if (!$token || trim($fileId) === '') {
            return null;
        }

        try {
            $metaRes = self::httpClient(10)->get("https://api.telegram.org/bot{$token}/getFile", [
                'file_id' => $fileId,
            ]);
            if (!$metaRes->successful()) {
                return null;
            }
            $fileInfo = $metaRes->json('result');
            $filePath = $fileInfo['file_path'] ?? null;
            $fileSize = (int) ($fileInfo['file_size'] ?? 0);
            if (!$filePath || $fileSize > 12 * 1024 * 1024) {
                return null;
            }

            $fileRes = self::httpClient(20)->get("https://api.telegram.org/file/bot{$token}/{$filePath}");
            if (!$fileRes->successful()) {
                return null;
            }

            $bytes = $fileRes->body();
            if (!is_string($bytes) || $bytes === '' || strlen($bytes) > 12 * 1024 * 1024) {
                return null;
            }

            $imgInfo = @getimagesizefromstring($bytes);
            $mime = is_array($imgInfo) ? ($imgInfo['mime'] ?? '') : '';
            $allowedMimes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
            if (!in_array($mime, $allowedMimes, true)) {
                return null;
            }

            // Re-encode large photos via GD if available so DB/API payloads stay fast & compact
            if (strlen($bytes) > 700_000 && function_exists('imagecreatefromstring')) {
                $src = @imagecreatefromstring($bytes);
                if ($src !== false) {
                    $w = imagesx($src);
                    $h = imagesy($src);
                    $maxDim = 1600;
                    $target = $src;
                    if ($w > $maxDim || $h > $maxDim) {
                        $ratio = min($maxDim / $w, $maxDim / $h);
                        $nw = max(1, (int) round($w * $ratio));
                        $nh = max(1, (int) round($h * $ratio));
                        $resized = imagecreatetruecolor($nw, $nh);
                        if ($resized !== false) {
                            imagecopyresampled($resized, $src, 0, 0, 0, 0, $nw, $nh, $w, $h);
                            $target = $resized;
                        }
                    }
                    ob_start();
                    imagejpeg($target, null, 82);
                    $jpegBytes = ob_get_clean();
                    if ($target !== $src) {
                        imagedestroy($target);
                    }
                    imagedestroy($src);
                    if (is_string($jpegBytes) && $jpegBytes !== '') {
                        return 'data:image/jpeg;base64,' . base64_encode($jpegBytes);
                    }
                }
            }

            return 'data:' . $mime . ';base64,' . base64_encode($bytes);
        } catch (\Throwable $e) {
            Log::warning('Telegram downloadPhotoAsDataUri error: ' . $e->getMessage());
            return null;
        }
    }

    protected static function buildOtherPaymentOrderMessage($order, string $action = 'created', bool $isUpdated = false): array
    {
        $header = match ($action) {
            'paid' => "✅ <b>Прочий платёж оплачен (#OP-{$order->id})</b>",
            'rejected' => "❌ <b>Заказ платежа отклонён (#OP-{$order->id})</b>",
            default => $isUpdated
                ? "🧾 <b>Заказ платежа (#OP-{$order->id})</b> <i>(обновлено)</i>"
                : "🧾 <b>Новый заказ платежа (#OP-{$order->id})</b>",
        };

        $text = "{$header}\n\n";
        if (($order->priority ?? 'normal') === 'urgent' && $action === 'created') {
            $text .= "🔴 <b>СРОЧНЫЙ ПЛАТЁЖ</b>\n";
        }
        if (!empty($order->project?->name)) {
            $text .= "📁 <b>Проект:</b> " . self::escape((string) $order->project->name) . "\n";
        }
        $text .= "👤 <b>Кому:</b> " . self::escape((string) ($order->recipient ?? '—')) . "\n";
        $text .= "💳 <b>Карта / Реквизиты (нажмите для копирования):</b> " . self::formatCardForTelegram((string) ($order->card_or_requisites ?? '—')) . "\n";
        $text .= "🎯 <b>Цель:</b> " . self::escape((string) ($order->purpose ?? '—')) . "\n";
        $baseAmount = (float) ($order->amount ?? 0);
        $text .= "💰 <b>Сумма:</b> " . number_format($baseAmount, 0, '.', ' ') . " UZS\n";

        if (!empty($order->desired_date)) {
            $d = is_string($order->desired_date) ? substr($order->desired_date, 0, 10) : $order->desired_date->format('Y-m-d');
            $text .= "📅 <b>Желаемая дата:</b> {$d}\n";
        }
        if (!empty($order->comments)) {
            $text .= "💬 <b>Комментарий:</b> " . self::escape((string) $order->comments) . "\n";
        }
        if (!empty($order->created_by)) {
            $text .= "✍️ <b>Заказал:</b> " . self::escape((string) $order->created_by) . "\n";
        }
        if ($action === 'paid' && !empty($order->paid_by)) {
            $text .= "✅ <b>Оплатил:</b> " . self::escape((string) $order->paid_by) . "\n";
            if (!empty($order->report_id)) {
                $text .= "📊 <b>Проведено в «Прочие расходы»</b>\n";
            }
        }
        if ($action === 'created') {
            $text .= "\n📷 <i>Чтобы отметить «Оплачено», сначала отправьте фото чека (ответом на это сообщение).</i>";
        }

        $options = [];
        if ($action === 'created') {
            $keyboard = [
                [
                    ['text' => '✅ Оплачено', 'callback_data' => "op_paid:{$order->id}"],
                    ['text' => '❌ Отклонить', 'callback_data' => "op_reject:{$order->id}"],
                ],
                [
                    ['text' => '✏️ Изменить сумму', 'callback_data' => "op_amt:{$order->id}"],
                ],
            ];
            if ($appUrl = self::buildPaymentOrdersAppUrl()) {
                $keyboard[] = [
                    ['text' => '🔗 Открыть в Tezi.uz', 'url' => $appUrl],
                ];
            }
            $options['reply_markup'] = ['inline_keyboard' => $keyboard];
        }

        return ['text' => $text, 'options' => $options];
    }

    public static function sendOtherPaymentOrderNotification($order, string $action = 'created', string $lang = 'ru'): bool
    {
        $financiers = self::resolveVerifiedFinanciers();
        if ($financiers->isEmpty()) {
            Log::warning("No bot-verified financier (role=financier with linked telegram_id) found for payment order #OP-{$order->id}; DM skipped.");
            return false;
        }

        $payload = self::buildOtherPaymentOrderMessage($order, $action, false);
        $text = $payload['text'];
        $options = $payload['options'];

        $cardMessages = \Illuminate\Support\Facades\Cache::get("tg_order_card_msgs:{$order->id}", []);
        if (!is_array($cardMessages)) {
            $cardMessages = [];
        }

        $anySent = false;
        foreach ($financiers as $financier) {
            $chatId = (string) $financier->telegram_id;
            $res = self::sendMessage($chatId, $text, null, $options);
            if ($res) {
                $anySent = true;
                $sentMsgId = (int) ($res['result']['message_id'] ?? 0);
                if ($sentMsgId > 0 && $action === 'created') {
                    self::registerOrderNotificationMessage((int) $order->id, $chatId, $sentMsgId);
                    $cardMessages[$chatId] = $sentMsgId;
                }
            }
        }

        if ($action === 'created' && !empty($cardMessages)) {
            \Illuminate\Support\Facades\Cache::put("tg_order_card_msgs:{$order->id}", $cardMessages, now()->addDays(14));
        }

        return $anySent;
    }

    public static function updateOtherPaymentOrderNotification($order, array $changeLines = [], ?string $actorName = null): bool
    {
        if (in_array((string) ($order->status ?? ''), ['paid', 'rejected'], true)) {
            return false;
        }

        $orderId = (int) $order->id;
        $cardMessages = \Illuminate\Support\Facades\Cache::get("tg_order_card_msgs:{$orderId}", []);
        if (!is_array($cardMessages)) {
            $cardMessages = [];
        }

        // Fallback for orders created before tg_order_card_msgs was introduced:
        // take the first registered notification message per chat_id.
        if (empty($cardMessages)) {
            $fallbackLists = [
                \Illuminate\Support\Facades\Cache::get("tg_target_msg_list:order:{$orderId}", []),
                \Illuminate\Support\Facades\Cache::get("tg_order_msg_list:{$orderId}", []),
            ];
            foreach ($fallbackLists as $list) {
                if (!is_array($list)) {
                    continue;
                }
                foreach ($list as $entry) {
                    $cId = (string) ($entry['chat_id'] ?? '');
                    $mId = (int) ($entry['message_id'] ?? 0);
                    if ($cId !== '' && $mId > 0 && !isset($cardMessages[$cId])) {
                        $cardMessages[$cId] = $mId;
                    }
                }
            }
        }

        if (empty($cardMessages)) {
            return false;
        }

        $payload = self::buildOtherPaymentOrderMessage($order, 'created', true);
        $anyUpdated = false;

        foreach ($cardMessages as $chatId => $messageId) {
            $msgId = (int) $messageId;
            if ((string) $chatId === '' || $msgId <= 0) {
                continue;
            }

            $edited = self::editMessageText((string) $chatId, $msgId, $payload['text'], $payload['options']);
            if ($edited) {
                $anyUpdated = true;
            }

            if (!empty($changeLines)) {
                $ping = "✏️ <b>Заказ #OP-{$orderId} обновлён</b>"
                    . ($actorName ? " (" . self::escape($actorName) . ")" : '')
                    . "\n" . implode("\n", $changeLines);
                self::sendMessage((string) $chatId, $ping, null, [
                    'reply_to_message_id' => $msgId,
                ]);
            }
        }

        return $anyUpdated;
    }

    /**
     * Notify the employee who ordered a payment via bot DM (never into groups) when paid/rejected.
     */
    public static function notifyOrderCreatorStatus($order, string $action, ?string $reason = null): bool
    {
        $creatorName = trim((string) ($order->created_by ?? ''));
        if ($creatorName === '') {
            return false;
        }

        $lower = mb_strtolower($creatorName);
        $creator = \App\Models\User::query()
            ->whereNotNull('telegram_id')
            ->where('telegram_id', '!=', '')
            ->where(function ($q) use ($lower) {
                $q->whereRaw('LOWER(name) = ?', [$lower])
                    ->orWhereRaw('LOWER(email) = ?', [$lower]);
            })
            ->first();

        if (!$creator || empty($creator->telegram_id)) {
            return false;
        }

        // Skip duplicate DM if the creator is themselves a financier (already notified above)
        if ($creator->role === \App\Enums\UserRole::Financier) {
            return false;
        }

        $header = $action === 'paid'
            ? "✅ <b>Ваш заказ платежа оплачен (#OP-{$order->id})</b>"
            : "❌ <b>Ваш заказ платежа отклонён (#OP-{$order->id})</b>";

        $baseAmount = (float) ($order->amount ?? 0);
        $commission = (float) ($order->commission ?? 0);
        $text = "{$header}\n\n"
            . "👤 <b>Кому:</b> " . self::escape((string) ($order->recipient ?? '—')) . "\n"
            . "💳 <b>Карта / Реквизиты:</b> " . self::formatCardForTelegram((string) ($order->card_or_requisites ?? '—')) . "\n"
            . "🎯 <b>Цель:</b> " . self::escape((string) ($order->purpose ?? '—')) . "\n"
            . ($commission > 0
                ? ("💰 <b>Сумма заказа:</b> " . number_format($baseAmount, 0, '.', ' ') . " UZS\n"
                    . "🏦 <b>Комиссия банка:</b> +" . number_format($commission, 0, '.', ' ') . " UZS\n"
                    . "💵 <b>Итого с комиссией:</b> " . number_format($baseAmount + $commission, 0, '.', ' ') . " UZS\n")
                : ("💰 <b>Сумма:</b> " . number_format($baseAmount, 0, '.', ' ') . " UZS\n"));

        if ($action === 'paid' && !empty($order->paid_by)) {
            $text .= "💳 <b>Оплатил:</b> " . self::escape((string) $order->paid_by) . "\n";
        }
        $commentText = $reason ?: ($order->comments ?? null);
        if (!empty($commentText)) {
            $text .= "💬 <b>Комментарий:</b> " . self::escape((string) $commentText) . "\n";
        }

        return (bool) self::sendMessage((string) $creator->telegram_id, $text);
    }
}

