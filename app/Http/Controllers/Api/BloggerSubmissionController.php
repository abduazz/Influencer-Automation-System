<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BloggerSubmission;
use App\Models\Integration;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;

use App\Services\SubdomainService;

class BloggerSubmissionController extends Controller
{
    public function formatSubmission(BloggerSubmission $sub): array
    {
        $rawData = is_array($sub->data) ? $sub->data : [];
        $formattedData = $rawData;

        foreach ($rawData as $key => $val) {
            if (is_string($val) && preg_match('/^slot_\d+$/', $key) && MediaController::isDataUri($val)) {
                $formattedData[$key] = MediaController::signedUrl('api.media.submission-slot', [
                    'submission' => $sub->id,
                    'slot' => $key,
                ]);
            }
        }

        return [
            'id' => (string) $sub->id,
            'integrationId' => (string) $sub->integration_id,
            'submittedAt' => $sub->submitted_at ? $sub->submitted_at->toISOString() : now()->toISOString(),
            'status' => $sub->status,
            'data' => $formattedData,
        ];
    }

    public function getItemsArray(?Request $request = null): array
    {
        $request = $request ?? request();
        $scopedProjectIds = SubdomainService::getScopedProjectIds($request);

        $query = BloggerSubmission::query()->orderBy('id');

        if ($scopedProjectIds !== null) {
            $query->whereHas('integration', function ($q) use ($scopedProjectIds) {
                $q->whereIn('project_id', $scopedProjectIds);
            });
        }

        $items = [];
        $query->chunk(50, function ($chunk) use (&$items): void {
            foreach ($chunk as $sub) {
                $items[] = $this->formatSubmission($sub);
            }
        });

        return $items;
    }

    public function index(?Request $request = null)
    {
        return response()->json($this->getItemsArray($request));
    }

    public function store(Request $request)
    {
        $rawId = $request->input('integrationId');

        Log::info('BloggerSubmission store called', [
            'integrationId_raw' => $rawId,
            'lang' => $request->input('lang'),
            'data_keys' => array_keys((array) $request->input('data', [])),
        ]);

        // Validate basic shape (not DB existence yet — we resolve it below)
        $request->validate([
            'integrationId' => 'required|string',
            'status' => 'nullable|in:pending,approved,rejected',
            'data' => 'required|array',
            'lang' => 'nullable|string|in:ru,en,uz',
        ]);

        // Resolve integration strictly by blogger_cabinet_token first, then numeric ID
        $integration = Integration::resolveByTokenOrId($rawId);

        if (!$integration) {
            Log::error('BloggerSubmission: integration not found for id/token: ' . $rawId);
            return response()->json([
                'message' => 'Integration not found. Please use the correct blogger link.'
            ], 422);
        }

        Log::info('BloggerSubmission resolved integration: id=' . $integration->id . ' blogger=' . $integration->blogger_name);
        $integration->load('project');

        // Server-side validation of slot URLs
        $submittedData = $request->input('data', []);
        $appHost = strtolower(parse_url(config('app.url', ''), PHP_URL_HOST) ?? '');
        $requestHost = strtolower($request->getHost() ?? '');

        foreach ($submittedData as $key => $val) {
            if (!is_string($val) || trim($val) === '') {
                continue;
            }

            // Only validate slot values (ignore slot_X_submitted_at or other metadata)
            if (!preg_match('/^slot_(\d+)$/', $key, $matchSlot)) {
                continue;
            }
            $slotNum = (int) $matchSlot[1];

            // Resolve slot configuration safely (supports both indexed and associative slot items)
            $slotConfig = null;
            if (!empty($integration->slots_config) && is_array($integration->slots_config)) {
                foreach ($integration->slots_config as $cfg) {
                    if (is_array($cfg) && isset($cfg['slot']) && (int) $cfg['slot'] === $slotNum) {
                        $slotConfig = $cfg;
                        break;
                    }
                }
                if (!$slotConfig && isset($integration->slots_config[$slotNum - 1]) && is_array($integration->slots_config[$slotNum - 1])) {
                    $slotConfig = $integration->slots_config[$slotNum - 1];
                }
            }

            $slotPlatform = $slotConfig['platform'] ?? $integration->platform ?? 'Instagram';
            $slotFormat = $slotConfig['format'] ?? null;
            if (!$slotFormat) {
                $slotFormat = match ($slotPlatform) {
                    'Instagram' => 'Stories',
                    'Telegram' => 'Post',
                    'YouTube' => 'Shorts',
                    'TikTok' => 'VideoPost',
                    default => 'Post',
                };
            }

            $isBase64Image = str_starts_with($val, 'data:image/');
            $isStories = strtolower($slotFormat) === 'stories';

            if ($isBase64Image) {
                if (!$isStories) {
                    return response()->json([
                        'message' => "Slot #{$slotNum} ({$slotPlatform} - {$slotFormat}): Rasm va skrinshotlar faqat Stories uchun ruxsat etilgan. Iltimos, e'lon qilingan video/post havolasini kiriting!",
                        'errors' => [$key => ["Rasm va skrinshotlar faqat Stories uchun ruxsat etilgan."]]
                    ], 422);
                }
                // Screenshot/image proof is valid only for Stories
                continue;
            }

            // Existing media URL (previously uploaded screenshot)
            if (MediaController::isMediaUrl($val)) {
                continue;
            }

            // Mock file preview simulator
            if (str_starts_with($val, 'mock')) {
                continue;
            }

            $rawTrimmed = trim($val);
            $trimmed = $rawTrimmed;

            // Auto-prefix protocol if missing
            if (!preg_match('~^https?://~i', $trimmed)) {
                $trimmed = 'https://' . ltrim($trimmed, '/');
                $submittedData[$key] = $trimmed;
            }

            $trimmedLower = strtolower($trimmed);

            // Block raw image file URLs for non-Stories
            if (!$isStories && preg_match('/\.(jpg|jpeg|png|webp|gif)(\?.*)?$/i', $trimmedLower)) {
                return response()->json([
                    'message' => "Slot #{$slotNum} ({$slotPlatform} - {$slotFormat}): Rasm fayli havolasi qabul qilinmaydi. Iltimos, e'lon qilingan video/post havolasini kiriting!",
                    'errors' => [$key => ["Rasm fayli havolasi qabul qilinmaydi."]]
                ], 422);
            }

            // 1. Block cabinet links
            if ($this->isCabinetUrl($rawTrimmed, $trimmed, $appHost, $requestHost)) {
                return response()->json([
                    'message' => "Slot #{$slotNum}: Kabinet havolasini yuborish taqiqlangan. Iltimos, e'lon qilingan post havolasini kiriting!",
                    'errors' => [$key => ["Kabinet havolasini yuborish taqiqlangan."]]
                ], 422);
            }

            // 2. Validate URL protocol
            if (!str_starts_with($trimmedLower, 'http://') && !str_starts_with($trimmedLower, 'https://')) {
                return response()->json([
                    'message' => "Slot #{$slotNum} ({$slotPlatform}): Havola formati noto'g'ri.",
                    'errors' => [$key => ["Havola formati noto'g'ri."]]
                ], 422);
            }

            // 3. Platform specific domain validation
            if ($slotPlatform === 'Instagram') {
                if (!str_contains($trimmedLower, 'instagram.com') && !str_contains($trimmedLower, 'instagr.am')) {
                    return response()->json([
                        'message' => "Slot #{$slotNum} (Instagram): Iltimos, haqiqiy Instagram havolasini kiriting!",
                        'errors' => [$key => ["Haqiqiy Instagram havolasi talab qilinadi."]]
                    ], 422);
                }
                if (strtolower($slotFormat) === 'reels') {
                    if (!str_contains($trimmedLower, '/reel/') && !str_contains($trimmedLower, '/reels/') && !str_contains($trimmedLower, '/p/')) {
                        return response()->json([
                            'message' => "Slot #{$slotNum} (Instagram - Reels): Iltimos, haqiqiy Reels video havolasini kiriting (https://www.instagram.com/reel/...)!",
                            'errors' => [$key => ["Haqiqiy Reels video havolasi talab qilinadi."]]
                        ], 422);
                    }
                }
            } elseif ($slotPlatform === 'Telegram' && !str_contains($trimmedLower, 't.me') && !str_contains($trimmedLower, 'telegram.me') && !str_contains($trimmedLower, 'telegram.org') && !str_contains($trimmedLower, 'telegram.dog')) {
                return response()->json([
                    'message' => "Slot #{$slotNum} (Telegram): Iltimos, haqiqiy Telegram havolasini kiriting!",
                    'errors' => [$key => ["Haqiqiy Telegram havolasi talab qilinadi."]]
                ], 422);
            } elseif ($slotPlatform === 'YouTube' && !str_contains($trimmedLower, 'youtube.com') && !str_contains($trimmedLower, 'youtu.be')) {
                return response()->json([
                    'message' => "Slot #{$slotNum} (YouTube): Iltimos, haqiqiy YouTube havolasini kiriting!",
                    'errors' => [$key => ["Haqiqiy YouTube havolasi talab qilinadi."]]
                ], 422);
            } elseif ($slotPlatform === 'TikTok' && !str_contains($trimmedLower, 'tiktok.com')) {
                return response()->json([
                    'message' => "Slot #{$slotNum} (TikTok): Iltimos, haqiqiy TikTok havolasini kiriting!",
                    'errors' => [$key => ["Haqiqiy TikTok havolasi talab qilinadi."]]
                ], 422);
            }
        }


        $existingSub = BloggerSubmission::where('integration_id', $integration->id)->first();
        $oldData = $existingSub ? ($existingSub->data ?? []) : [];

        $incomingData = $submittedData;
        $mergedData = $oldData;
        $nowIso = now()->toISOString();
        foreach ($incomingData as $k => $v) {
            if (is_string($v) && MediaController::isMediaUrl($v)) {
                $resolved = $oldData[$k] ?? MediaController::resolveMediaUrlToDataUri($v);
                if (is_string($resolved) && $resolved !== '') {
                    $mergedData[$k] = $resolved;
                    $incomingData[$k] = $resolved;
                    continue;
                }
            }
            if ($v !== null && $v !== '') {
                $mergedData[$k] = $v;
                if (preg_match('/^slot_\d+$/', $k)) {
                    if (empty($mergedData["{$k}_submitted_at"])) {
                        $mergedData["{$k}_submitted_at"] = $nowIso;
                    }
                }
            } elseif (!isset($mergedData[$k])) {
                $mergedData[$k] = $v;
            }
        }

        $sub = BloggerSubmission::updateOrCreate(
            ['integration_id' => $integration->id],
            [
                'status' => 'approved',
                'submitted_at' => now(),
                'data' => $mergedData,
            ]
        );

        // Sync published slot metadata back into Integration->slots_config for Timeline consistency
        $rawConfig = is_array($integration->slots_config) ? $integration->slots_config : [];
        $slotsCount = max((int) ($integration->slots_count ?: 1), count($rawConfig));
        if ($slotsCount > 0) {
            $updatedConfig = [];
            $configChanged = false;
            for ($i = 1; $i <= $slotsCount; $i++) {
                $slotEntry = $rawConfig[$i - 1] ?? [
                    'slot' => $i,
                    'platform' => $integration->platform ?? 'Instagram',
                    'format' => 'Post',
                    'projectId' => (string) $integration->project_id,
                ];
                $slotKey = "slot_{$i}";
                if (!empty($mergedData[$slotKey]) && is_string($mergedData[$slotKey])) {
                    $slotEntry['isPublished'] = true;
                    $slotEntry['publishedUrl'] = $mergedData[$slotKey];
                    if (empty($slotEntry['publishedAt'])) {
                        $slotEntry['publishedAt'] = $mergedData["{$slotKey}_submitted_at"] ?? $nowIso;
                    }
                    $configChanged = true;
                }
                $updatedConfig[] = $slotEntry;
            }
            if ($configChanged) {
                $integration->slots_config = $updatedConfig;

                // Auto-complete paid deals once every slot has a submitted proof
                $publishedCount = 0;
                for ($i = 1; $i <= $slotsCount; $i++) {
                    $val = $mergedData["slot_{$i}"] ?? null;
                    if (is_string($val) && trim($val) !== '') {
                        $publishedCount++;
                    }
                }
                $isPaidInProgress = $integration->kanban_stage === 'paid_in_progress';
                $isFullyPaid = ((float) ($integration->total_amount ?? 0) > 0 && (float) ($integration->paid_amount ?? 0) >= (float) $integration->total_amount - 0.01)
                    || ((int) ($integration->paid_slots_count ?? 0) >= $slotsCount);
                if ($publishedCount >= $slotsCount && $isPaidInProgress && $isFullyPaid && $integration->status !== 'paused') {
                    $integration->kanban_stage = 'completed';
                    $integration->status = 'completed';
                }

                $integration->saveQuietly();
            }
        }

        Log::info('BloggerSubmission saved, sub ID: ' . $sub->id);

        // Find newly filled or genuinely updated slot keys (do not re-send old unchanged slots)
        $newlyFilledKeys = [];
        $normalizeComparableSlotVal = static function ($val): string {
            $trimmed = is_string($val) ? trim($val) : (string) $val;
            if ($trimmed === '' || str_starts_with($trimmed, 'data:')) {
                return $trimmed;
            }
            return (string) preg_replace('~^https?://~i', '', $trimmed);
        };

        foreach ($incomingData as $key => $value) {
            if (!preg_match('/^slot_\d+$/', $key)) {
                continue;
            }
            $newVal = is_string($value) ? trim($value) : $value;
            $oldVal = isset($oldData[$key]) && is_string($oldData[$key]) ? trim($oldData[$key]) : ($oldData[$key] ?? null);
            if (!empty($newVal) && (empty($oldVal) || $normalizeComparableSlotVal($newVal) !== $normalizeComparableSlotVal($oldVal))) {
                $newlyFilledKeys[] = $key;
            }
        }

        Log::info('BloggerSubmission diff:', [
            'oldKeys' => array_keys($oldData),
            'incomingKeys' => array_keys($incomingData),
            'newlyFilledKeys' => $newlyFilledKeys,
        ]);

        // Send Telegram notification synchronously to ensure delivery and prevent closure serialization failures with large Base64 screenshots
        $lang = $request->input('lang', 'uz');
        $data = $mergedData;
        try {
            Log::info('Sending Telegram submission notification for integration: ' . $integration->id . ' blogger: ' . $integration->blogger_name);
            $result = \App\Services\TelegramService::sendSubmissionNotification($integration, $data, $lang, $newlyFilledKeys);
            Log::info('Telegram sendSubmissionNotification result: ' . ($result ? 'true' : 'false'));
        } catch (\Throwable $e) {
            Log::error("Failed to send submission webhook: " . $e->getMessage());
        }

        $sub->refresh();
        $freshIntegration = $integration->fresh();

        \App\Services\ActivityLogger::submission('RECEIVED', "Получен отчет от блогера '{$integration->blogger_name}' (интеграция #{$integration->id})", [
            'submission_id' => $sub->id,
            'integration_id' => $integration->id,
            'blogger_name' => $integration->blogger_name,
            'filled_keys' => $newlyFilledKeys,
        ]);

        $payload = $this->formatSubmission($sub);
        $payload['integration'] = $freshIntegration
            ? app(IntegrationController::class)->formatIntegration($freshIntegration)
            : null;

        return response()->json($payload, 201);
    }

    public function destroy($id)
    {
        $sub = BloggerSubmission::findOrFail($id);
        $subId = $sub->id;
        $integrationId = $sub->integration_id;

        $sub->delete();

        // Clear published flags in parent Integration->slots_config so Timeline & Dashboard stay consistent
        if ($integrationId) {
            $integration = Integration::find($integrationId);
            if ($integration && is_array($integration->slots_config)) {
                $cleanedConfig = array_map(function ($slot) {
                    if (!is_array($slot)) {
                        return $slot;
                    }
                    unset($slot['publishedUrl'], $slot['publishedAt']);
                    $slot['isPublished'] = false;
                    if (($slot['stage'] ?? '') === 'published') {
                        $slot['stage'] = 'planned';
                    }
                    return $slot;
                }, $integration->slots_config);
                $integration->slots_config = $cleanedConfig;
                if ($integration->kanban_stage === 'completed' || $integration->status === 'completed') {
                    $integration->kanban_stage = 'paid_in_progress';
                    $integration->status = 'active';
                }
                $integration->saveQuietly();
            }
        }

        \App\Services\ActivityLogger::submission('DELETED', "Удален отчет блогера ID #{$subId} (интеграция #{$integrationId})", [
            'submission_id' => $subId,
            'integration_id' => $integrationId,
        ]);

        return response()->json(null, 204);
    }

    /**
     * Detect whether a submitted URL points to the blogger cabinet rather than an external publication.
     */
    private function isCabinetUrl(string $rawTrimmed, string $normalizedUrl, string $appHost, string $requestHost): bool
    {
        if (preg_match('~^/c(/|$)~i', $rawTrimmed)) {
            return true;
        }

        $parsedHost = strtolower((string) (parse_url($normalizedUrl, PHP_URL_HOST) ?? ''));
        $parsedPath = strtolower((string) (parse_url($normalizedUrl, PHP_URL_PATH) ?? ''));
        $parsedQuery = strtolower((string) (parse_url($normalizedUrl, PHP_URL_QUERY) ?? ''));

        if ($parsedHost !== '') {
            foreach (array_filter([$appHost, $requestHost, 'tezi.uz', 'khalilovdev.uz']) as $ownHost) {
                if ($parsedHost === $ownHost || str_ends_with($parsedHost, '.' . $ownHost)) {
                    return true;
                }
            }
        }

        parse_str($parsedQuery, $queryParams);
        if (array_key_exists('cabinet', $queryParams)) {
            return true;
        }

        return $parsedPath === '/cabinet' || str_starts_with($parsedPath, '/cabinet/');
    }
}
