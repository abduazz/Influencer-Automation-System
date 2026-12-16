<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\ChatMessage;
use App\Models\Integration;
use App\Models\KanbanColumn;
use App\Models\Report;
use App\Services\InstagramApiService;
use App\Services\TelegramService;
use App\Services\SubdomainService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

class IntegrationController extends Controller
{
    public function ensureSlotsConfigPopulated(Integration $integration, ?array $rawConfig = null, ?int $overrideSlotsCount = null): array
    {
        $slotsCount = max(1, (int) ($overrideSlotsCount ?? $integration->slots_count ?? 1));
        $raw = is_array($rawConfig) ? $rawConfig : (is_array($integration->slots_config) ? $integration->slots_config : []);

        $normalized = [];
        for ($i = 1; $i <= $slotsCount; $i++) {
            $found = null;
            foreach ($raw as $item) {
                if (is_array($item) && isset($item['slot']) && (int) $item['slot'] === $i) {
                    $found = $item;
                    break;
                }
            }
            if (!$found && isset($raw[$i - 1]) && is_array($raw[$i - 1])) {
                $found = $raw[$i - 1];
            }

            $defaultPlatform = $found['platform'] ?? $integration->platform ?? 'Instagram';
            $defaultFormat = $found['format'] ?? match ($defaultPlatform) {
                'Instagram' => 'Stories',
                'Telegram' => 'Post',
                'YouTube' => 'Shorts',
                'TikTok' => 'VideoPost',
                default => 'Post',
            };

            $isPub = !empty($found['isPublished']) || !empty($found['publishedUrl']);
            $existingStage = $found['stage'] ?? null;
            $stage = $isPub ? 'published' : (in_array($existingStage, ['planned', 'review', 'published'], true) ? ($existingStage === 'published' ? 'planned' : $existingStage) : 'planned');

            $normalized[] = array_merge($found ?? [], [
                'slot' => $i,
                'platform' => $defaultPlatform,
                'format' => $defaultFormat,
                'projectId' => $found['projectId'] ?? (string) $integration->project_id,
                'stage' => $stage,
            ]);
        }

        return $normalized;
    }

    public function sanitizeRequisitesScans($reqs, int $integrationId)
    {
        if (!is_array($reqs)) {
            return $reqs;
        }

        if (isset($reqs['passportFrontScan']) && MediaController::isDataUri($reqs['passportFrontScan'])) {
            $reqs['passportFrontScan'] = MediaController::signedUrl('api.media.integration-requisite-scan', [
                'integration' => $integrationId,
                'side' => 'front',
            ]);
        }

        if (isset($reqs['passportBackScan']) && MediaController::isDataUri($reqs['passportBackScan'])) {
            $reqs['passportBackScan'] = MediaController::signedUrl('api.media.integration-requisite-scan', [
                'integration' => $integrationId,
                'side' => 'back',
            ]);
        }

        return $reqs;
    }

    public function formatIntegration(Integration $integration, ?array $paymentStageIds = null): array
    {
        if (blank($integration->blogger_cabinet_token)) {
            $token = Integration::generateCabinetToken($integration->blogger_name ?: 'blogger');
            DB::table('integrations')->where('id', $integration->id)->update(['blogger_cabinet_token' => $token]);
            $integration->blogger_cabinet_token = $token;
        }

        $paymentStageIds = $paymentStageIds ?? KanbanColumn::getPaymentReadyStageIds();
        $isPaymentReadyStage = in_array((string) $integration->kanban_stage, $paymentStageIds, true);

        $slotsConfig = is_array($integration->slots_config) ? $integration->slots_config : [];
        foreach ($slotsConfig as $idx => $slotItem) {
            if (is_array($slotItem) && isset($slotItem['publishedUrl']) && MediaController::isDataUri($slotItem['publishedUrl'])) {
                $slotNum = isset($slotItem['slot']) ? (int) $slotItem['slot'] : ($idx + 1);
                $slotsConfig[$idx]['publishedUrl'] = MediaController::signedUrl('api.media.integration-slot', [
                    'integration' => $integration->id,
                    'slot' => $slotNum,
                ]);
            }
        }

        $pendingReceipt = null;
        if ($isPaymentReadyStage) {
            $cachedReceipt = Cache::get("tg_int_receipt:{$integration->id}");
            if (is_string($cachedReceipt) && $cachedReceipt !== '') {
                $pendingReceipt = MediaController::isDataUri($cachedReceipt)
                    ? MediaController::signedUrl('api.media.integration-pending-receipt', ['integration' => $integration->id])
                    : $cachedReceipt;
            }
        }

        return [
            'id' => (string) $integration->id,
            'projectId' => (string) $integration->project_id,
            'bloggerName' => $integration->blogger_name,
            'bloggerPageLink' => $integration->blogger_page_link ?? '',
            'telegramUsername' => $integration->telegram_username ?? '',
            'telegramChatId' => $integration->telegram_chat_id ? (string) $integration->telegram_chat_id : null,
            'startDate' => $integration->start_date ? $integration->start_date->format('Y-m-d') : '',
            'platform' => $integration->platform,
            'referralLink' => $integration->referral_link ?? '',
            'pricePerSlot' => (float) $integration->price_per_slot,
            'slotsCount' => $integration->slots_count,
            'paidSlotsCount' => $integration->paid_slots_count,
            'paidAmount' => (float) $integration->paid_amount,
            'totalAmount' => (float) $integration->total_amount,
            'currency' => 'UZS',
            'endDate' => $integration->end_date ? $integration->end_date->format('Y-m-d') : '',
            'status' => $integration->status,
            'kanbanStage' => $integration->kanban_stage,
            'createdBy' => $integration->created_by ?? '',
            'bloggerCabinetToken' => $integration->blogger_cabinet_token,
            'slotsConfig' => $slotsConfig,
            'comments' => $integration->comments ?? [],
            'subscribersCount' => $integration->subscribers_count ? (int) $integration->subscribers_count : null,
            'subscribersUpdatedAt' => $integration->subscribers_updated_at ? $integration->subscribers_updated_at->toISOString() : null,
            'subscribersHistory' => $integration->subscribers_history ?? [],
            'requisites' => $this->sanitizeRequisitesScans($integration->requisites, (int) $integration->id),
            'pendingReceipt' => $pendingReceipt,
            'pendingCommission' => 0,
            'createdAt' => $integration->created_at ? $integration->created_at->toISOString() : null,
            'updatedAt' => $integration->updated_at ? $integration->updated_at->toISOString() : null,
        ];
    }

    public function getItemsArray(?Request $request = null): array
    {
        $request = $request ?? request();
        $scopedProjectIds = SubdomainService::getScopedProjectIds($request);

        $query = Integration::orderBy('updated_at', 'desc')
            ->orderBy('id', 'desc');

        if ($scopedProjectIds !== null) {
            $query->whereIn('project_id', $scopedProjectIds);
        }

        $paymentStageIds = KanbanColumn::getPaymentReadyStageIds();

        $items = [];
        $query->chunk(50, function ($chunk) use (&$items, $paymentStageIds): void {
            foreach ($chunk as $integration) {
                $items[] = $this->formatIntegration($integration, $paymentStageIds);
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
        $request->validate([
            'projectId' => 'required|exists:projects,id',
            'bloggerName' => 'required|string|max:255',
            'bloggerPageLink' => 'nullable|string',
            'telegramUsername' => 'nullable|string',
            'startDate' => 'nullable|date',
            'platform' => 'required|in:Telegram,Instagram,YouTube,MAX,TikTok',
            'referralLink' => 'nullable|string',
            'pricePerSlot' => 'required|numeric|min:0',
            'slotsCount' => 'required|integer|min:1',
            'paidSlotsCount' => 'nullable|integer|min:0',
            'currency' => 'nullable|string|in:UZS',
            'endDate' => 'nullable|date',
            'status' => 'nullable|in:active,completed,paused',
            'kanbanStage' => 'nullable|string',
            'createdBy' => 'nullable|string',
            'slotsConfig' => 'nullable|array',
            'comments' => 'nullable',
            'subscribersCount' => 'nullable|integer|min:0',
            'subscribersHistory' => 'nullable|array',
            'requisites' => 'nullable',
        ]);

        $authUser = app(\App\Services\AuthService::class)->resolveUserFromRequest($request);
        $createdByName = $authUser ? ($authUser->name ?: $authUser->email) : null;

        if (empty($createdByName)) {
            $createdByName = $request->input('createdBy');
        }
        $email = $request->header('X-User-Email');
        if (empty($createdByName) && $email) {
            $user = \App\Models\User::where('email', strtolower(trim($email)))->first();
            $createdByName = $user ? ($user->name ?: $email) : $email;
        }

        $subscribersCount = $request->input('subscribersCount');
        $subscribersHistory = $request->input('subscribersHistory');

        // If subscribersCount is provided but history is empty, generate initial realistic history
        if ($subscribersCount && empty($subscribersHistory)) {
            $subscribersHistory = InstagramApiService::generateInitialHistory((int) $subscribersCount);
        }

        $rawTg = trim($request->input('telegramUsername') ?? '');
        $tgClean = null;
        if ($rawTg !== '') {
            $parts = preg_split('/[,;\n]+/', $rawTg);
            $cleanedParts = [];
            foreach ($parts as $part) {
                $part = trim($part);
                if ($part === '')
                    continue;
                if (preg_match('#(?:t\.me|telegram\.me)/(?:s/)?([a-zA-Z0-9_]+)#i', $part, $m)) {
                    $part = $m[1];
                }
                $part = ltrim($part, '@');
                if ($part !== '') {
                    $cleanedParts[] = $part;
                }
            }
            $tgClean = implode(', ', $cleanedParts) ?: null;
        }

        $pricePerSlot = (float) ($request->pricePerSlot ?? 0);
        $slotsCount = (int) ($request->slotsCount ?? 1);
        $targetStage = $request->input('kanbanStage') ?: 'wishlist';
        $prePaymentStages = array_values(array_unique(array_merge(
            ['backlog', 'wishlist', 'negotiation', 'requisites_pending', 'ready_for_payment'],
            KanbanColumn::getPaymentReadyStageIds()
        )));
        $defaultPaidSlots = in_array($targetStage, $prePaymentStages, true) ? 0 : $slotsCount;
        $paidSlotsCount = $request->has('paidSlotsCount') && $request->paidSlotsCount !== null
            ? (int) $request->paidSlotsCount
            : $defaultPaidSlots;

        $totalAmount = $request->input('totalAmount', $request->input('total_amount'));
        if ($totalAmount === null || $totalAmount === '') {
            $totalAmount = $pricePerSlot * $slotsCount;
        } else {
            $totalAmount = (float) $totalAmount;
        }

        $paidAmount = $request->input('paidAmount', $request->input('paid_amount'));
        if ($paidAmount === null || $paidAmount === '') {
            $paidAmount = $pricePerSlot * $paidSlotsCount;
        } else {
            $paidAmount = (float) $paidAmount;
        }

        $startDate = $request->startDate ? $request->startDate : now()->format('Y-m-d');
        $endDate = $request->endDate ? $request->endDate : \Illuminate\Support\Carbon::parse($startDate)->addDays(14)->format('Y-m-d');

        $integration = Integration::create([
            'project_id' => $request->projectId,
            'blogger_name' => $request->bloggerName,
            'blogger_page_link' => $request->bloggerPageLink,
            'telegram_username' => $tgClean,
            'telegram_chat_id' => $request->input('telegramChatId') ?? $request->input('telegram_chat_id'),
            'start_date' => $startDate,
            'platform' => $request->platform,
            'referral_link' => $request->referralLink,
            'price_per_slot' => $pricePerSlot,
            'slots_count' => $slotsCount,
            'paid_slots_count' => $paidSlotsCount,
            'total_amount' => $totalAmount,
            'paid_amount' => $paidAmount,
            'currency' => 'UZS',
            'end_date' => $endDate,
            'status' => $request->status ?? 'active',
            'kanban_stage' => $request->input('kanbanStage') ?: 'wishlist',
            'created_by' => $createdByName,
            'slots_config' => $request->slotsConfig,
            'comments' => $request->comments,
            'subscribers_count' => $subscribersCount,
            'subscribers_updated_at' => $subscribersCount ? now() : null,
            'subscribers_history' => $subscribersHistory,
            'requisites' => $request->requisites,
        ]);

        if ($request->has('requisites') && is_array($request->requisites) && !empty($request->requisites['cardNumberOrIban'])) {
            try {
                \App\Models\BloggerRequisite::updateOrCreate(
                    ['integration_id' => $integration->id],
                    [
                        'blogger_name' => $integration->blogger_name,
                        'tax_status' => $request->requisites['taxStatus'] ?? 'card_transfer',
                        'full_name' => $request->requisites['fullName'] ?? $integration->blogger_name,
                        'card_number_or_iban' => $request->requisites['cardNumberOrIban'] ?? '',
                        'recipient_name' => $request->requisites['recipientName'] ?? $request->requisites['fullName'] ?? $integration->blogger_name,
                        'status' => $request->requisites['status'] ?? 'submitted',
                        'submitted_at' => $request->requisites['submittedAt'] ?? now(),
                    ]
                );
            } catch (\Throwable $e) {
                \Log::warning('Could not sync to blogger_requisites table on store: ' . $e->getMessage());
            }
        }

        $integration->refresh();

        self::notifyFinanciersRequisitesIfReady(
            $integration,
            !empty($integration->requisites['cardNumberOrIban']),
            true
        );

        \App\Services\ActivityLogger::integration('CREATED', "Создана интеграция #{$integration->id} блогера '{$integration->blogger_name}' (платформа: {$integration->platform}, слотов: {$integration->slots_count})", [
            'integration_id' => $integration->id,
            'blogger_name' => $integration->blogger_name,
            'platform' => $integration->platform,
            'project_id' => $integration->project_id,
            'price_per_slot' => $integration->price_per_slot,
            'slots_count' => $integration->slots_count,
        ]);

        return response()->json($this->formatIntegration($integration), 201);
    }

    public function update(Request $request, Integration $integration)
    {
        $request->validate([
            'projectId' => 'sometimes|required|exists:projects,id',
            'bloggerName' => 'sometimes|required|string|max:255',
            'bloggerPageLink' => 'nullable|string',
            'telegramUsername' => 'nullable|string',
            'startDate' => 'nullable|date',
            'platform' => 'sometimes|required|in:Telegram,Instagram,YouTube,MAX,TikTok',
            'referralLink' => 'nullable|string',
            'pricePerSlot' => 'sometimes|required|numeric|min:0',
            'slotsCount' => 'sometimes|required|integer|min:1',
            'paidSlotsCount' => 'nullable|integer|min:0',
            'paidAmount' => 'nullable|numeric|min:0',
            'currency' => 'nullable|string|in:UZS',
            'endDate' => 'nullable|date',
            'status' => 'sometimes|required|in:active,completed,paused',
            'kanbanStage' => 'nullable|string',
            'createdBy' => 'nullable|string',
            'slotsConfig' => 'nullable|array',
            'comments' => 'nullable',
            'subscribersCount' => 'nullable|integer|min:0',
            'subscribersHistory' => 'nullable|array',
            'requisites' => 'nullable',
        ]);

        $updateData = [];
        if ($request->has('projectId'))
            $updateData['project_id'] = $request->projectId;
        if ($request->has('bloggerName'))
            $updateData['blogger_name'] = $request->bloggerName;
        if ($request->has('bloggerPageLink')) {
            $updateData['blogger_page_link'] = $request->bloggerPageLink;
            $detectedPlat = InstagramApiService::detectPlatform($request->bloggerPageLink);
            if ($detectedPlat && (!$request->has('platform') || $request->input('platform') === 'Instagram')) {
                $updateData['platform'] = $detectedPlat;
            }
        }
        if ($request->has('telegramUsername')) {
            $rawTg = trim($request->input('telegramUsername') ?? '');
            $parts = preg_split('/[,;\n]+/', $rawTg);
            $cleanedParts = [];
            foreach ($parts as $part) {
                $part = trim($part);
                if ($part === '')
                    continue;
                if (preg_match('#(?:t\.me|telegram\.me)/(?:s/)?([a-zA-Z0-9_]+)#i', $part, $m)) {
                    $part = $m[1];
                }
                $part = ltrim($part, '@');
                if ($part !== '') {
                    $cleanedParts[] = $part;
                }
            }
            $cleanTg = implode(', ', $cleanedParts);
            $updateData['telegram_username'] = $cleanTg ?: null;

            $oldTg = $integration->telegram_username ? strtolower(trim(preg_replace('/[@\s]+/', '', $integration->telegram_username))) : '';
            $newTg = !empty($updateData['telegram_username']) ? strtolower(trim(preg_replace('/[@\s]+/', '', $updateData['telegram_username']))) : '';

            // If contact is cleared (unlinked) or changed to another contact, reset telegram_chat_id and clear old messages
            if ($newTg === '') {
                $updateData['telegram_chat_id'] = null;
                $updateData['telegram_username'] = null;
                ChatMessage::where('integration_id', $integration->id)->delete();
                Cache::forget('tg_history_sync_' . $integration->id);
            } elseif ($oldTg !== '' && $oldTg !== $newTg) {
                $updateData['telegram_chat_id'] = null;
                ChatMessage::where('integration_id', $integration->id)->delete();
                Cache::forget('tg_history_sync_' . $integration->id);
            }
        }
        if ($request->has('telegramChatId'))
            $updateData['telegram_chat_id'] = $request->input('telegramChatId') ?: null;
        if ($request->has('telegram_chat_id'))
            $updateData['telegram_chat_id'] = $request->input('telegram_chat_id') ?: null;
        if ($request->filled('startDate'))
            $updateData['start_date'] = $request->startDate;
        if ($request->has('platform') && !isset($updateData['platform']))
            $updateData['platform'] = $request->platform;
        if ($request->has('referralLink'))
            $updateData['referral_link'] = $request->referralLink;
        if ($request->has('pricePerSlot'))
            $updateData['price_per_slot'] = $request->pricePerSlot;
        if ($request->has('slotsCount'))
            $updateData['slots_count'] = $request->slotsCount;
        if ($request->has('totalAmount') || $request->has('total_amount'))
            $updateData['total_amount'] = $request->input('totalAmount', $request->input('total_amount'));
        if ($request->has('paidSlotsCount'))
            $updateData['paid_slots_count'] = $request->paidSlotsCount;
        if ($request->has('paidAmount'))
            $updateData['paid_amount'] = $request->paidAmount;
        if ($request->has('currency'))
            $updateData['currency'] = 'UZS';
        if ($request->filled('endDate'))
            $updateData['end_date'] = $request->endDate;
        if ($request->has('status'))
            $updateData['status'] = $request->status;
        if ($request->has('kanbanStage'))
            $updateData['kanban_stage'] = $request->kanbanStage;
        if ($request->has('createdBy') && empty($integration->created_by) && !empty($request->createdBy))
            $updateData['created_by'] = $request->createdBy;
        if ($request->has('slotsConfig')) {
            $incomingSlots = is_array($request->slotsConfig) ? $request->slotsConfig : [];
            $existingSlots = is_array($integration->slots_config) ? $integration->slots_config : [];
            foreach ($incomingSlots as $idx => $slotItem) {
                if (is_array($slotItem) && isset($slotItem['publishedUrl']) && MediaController::isMediaUrl($slotItem['publishedUrl'])) {
                    $resolved = MediaController::resolveMediaUrlToDataUri($slotItem['publishedUrl']);
                    if ($resolved !== null) {
                        $incomingSlots[$idx]['publishedUrl'] = $resolved;
                    } elseif (isset($existingSlots[$idx]['publishedUrl'])) {
                        $incomingSlots[$idx]['publishedUrl'] = $existingSlots[$idx]['publishedUrl'];
                    }
                }
            }
            $updateData['slots_config'] = $incomingSlots;
        }

        $targetKanbanStage = $updateData['kanban_stage'] ?? $integration->kanban_stage;
        if ($targetKanbanStage === 'paid_in_progress') {
            $effectiveSlotsCount = (int) ($updateData['slots_count'] ?? $integration->slots_count ?? 1);
            $rawConfigForSync = $updateData['slots_config'] ?? (is_array($integration->slots_config) ? $integration->slots_config : []);
            $updateData['slots_config'] = $this->ensureSlotsConfigPopulated($integration, $rawConfigForSync, $effectiveSlotsCount);
            if (!isset($updateData['paid_slots_count']) && (int) $integration->paid_slots_count === 0) {
                $updateData['paid_slots_count'] = $effectiveSlotsCount;
            }
        }
        if ($request->has('comments'))
            $updateData['comments'] = $request->comments;
        if ($request->has('requisites')) {
            $incomingReqs = $request->requisites;
            if (is_array($incomingReqs)) {
                $existingReqs = is_array($integration->requisites) ? $integration->requisites : [];
                foreach (['passportFrontScan', 'passportBackScan'] as $scanKey) {
                    if (isset($incomingReqs[$scanKey]) && MediaController::isMediaUrl($incomingReqs[$scanKey])) {
                        $resolved = MediaController::resolveMediaUrlToDataUri($incomingReqs[$scanKey]);
                        if ($resolved !== null) {
                            $incomingReqs[$scanKey] = $resolved;
                        } elseif (isset($existingReqs[$scanKey])) {
                            $incomingReqs[$scanKey] = $existingReqs[$scanKey];
                        }
                    }
                }
            }
            $updateData['requisites'] = $incomingReqs;
            if (is_array($request->requisites) && !empty($request->requisites['cardNumberOrIban'])) {
                try {
                    \App\Models\BloggerRequisite::updateOrCreate(
                        ['integration_id' => $integration->id],
                        [
                            'blogger_name' => $request->input('bloggerName', $integration->blogger_name),
                            'tax_status' => $request->requisites['taxStatus'] ?? 'card_transfer',
                            'full_name' => $request->requisites['fullName'] ?? $integration->blogger_name,
                            'card_number_or_iban' => $request->requisites['cardNumberOrIban'] ?? '',
                            'recipient_name' => $request->requisites['recipientName'] ?? $request->requisites['fullName'] ?? $integration->blogger_name,
                            'status' => $request->requisites['status'] ?? 'submitted',
                            'submitted_at' => $request->requisites['submittedAt'] ?? now(),
                        ]
                    );
                } catch (\Throwable $e) {
                    \Log::warning('Could not sync to blogger_requisites table on update: ' . $e->getMessage());
                }
            }
        }

        if ($request->has('subscribersCount')) {
            $updateData['subscribers_count'] = $request->subscribersCount;
            $updateData['subscribers_updated_at'] = now();
        }

        if ($request->has('subscribersHistory')) {
            $updateData['subscribers_history'] = $request->subscribersHistory;
        }

        $previousKanbanStage = $integration->kanban_stage;
        $previousReqs = is_array($integration->requisites) ? $integration->requisites : [];
        $previousCard = trim((string) ($previousReqs['cardNumberOrIban'] ?? ''));
        $oldBloggerName = $integration->blogger_name;
        $oldPlatform = $integration->platform;
        $oldProjectId = $integration->project_id;
        $oldBloggerPageLink = $integration->blogger_page_link;
        $oldPricePerSlot = (float) ($integration->price_per_slot ?? 0);

        $cleanOld = strtolower(trim(str_replace(['@', '#'], '', $oldBloggerName ?? '')));
        $cleanNew = strtolower(trim(str_replace(['@', '#'], '', $request->input('bloggerName', $oldBloggerName) ?? '')));
        $linkOld = trim($oldBloggerPageLink ?? '');
        $linkNew = trim($request->input('bloggerPageLink', $oldBloggerPageLink) ?? '');
        $platOld = strtolower($oldPlatform ?? '');
        $platNew = strtolower($request->input('platform', $oldPlatform) ?? '');

        $channelChanged = ($cleanOld !== $cleanNew) || ($linkOld !== $linkNew) || ($platOld !== $platNew);

        if ($channelChanged && !$request->has('subscribersHistory')) {
            // Channel changed: reset old channel's subscriber history and timestamps
            $updateData['subscribers_history'] = [];
            $updateData['subscribers_updated_at'] = null;
            if (!$request->has('subscribersCount') || $request->input('subscribersCount') === null || $request->input('subscribersCount') === '') {
                $updateData['subscribers_count'] = null;
            }
        }

        $integration->update($updateData);
        $integration->touch();

        // Sync changes to associated reports if key fields changed
        if ($oldBloggerName && $oldProjectId) {
            $cleanOld = strtolower(trim(str_replace(['@', '#'], '', $oldBloggerName)));
            $reportsToUpdate = Report::where('project_id', $oldProjectId)
                ->where('platform', $oldPlatform)
                ->get()
                ->filter(function ($r) use ($cleanOld) {
                    if (!$r->channel_blogger)
                        return false;
                    return strtolower(trim(str_replace(['@', '#'], '', $r->channel_blogger))) === $cleanOld;
                });

            $priceActuallyChanged = isset($updateData['price_per_slot'])
                && abs((float) $updateData['price_per_slot'] - $oldPricePerSlot) > 0.001;

            foreach ($reportsToUpdate as $rep) {
                $repUpdate = [];
                if (isset($updateData['blogger_name']))
                    $repUpdate['channel_blogger'] = $updateData['blogger_name'];
                if (isset($updateData['platform']))
                    $repUpdate['platform'] = $updateData['platform'];
                if (isset($updateData['project_id']))
                    $repUpdate['project_id'] = $updateData['project_id'];
                if (isset($updateData['blogger_page_link']))
                    $repUpdate['blogger_page_link'] = $updateData['blogger_page_link'];
                if (isset($updateData['referral_link']))
                    $repUpdate['destination'] = $updateData['referral_link'];
                if ($priceActuallyChanged && $reportsToUpdate->count() === 1) {
                    $comm = max(0.0, (float) ($rep->commission ?? 0));
                    $rawTot = ($rep->slots_count ?: 1) * (float) $updateData['price_per_slot'] + $comm;
                    $rawPaid = ($rep->paid_slots_count ?: $rep->slots_count ?: 1) * (float) $updateData['price_per_slot'] + $comm;
                    $repUpdate['price_per_slot'] = (float) $updateData['price_per_slot'];
                    $repUpdate['total_amount'] = (abs($rawTot - round($rawTot)) < 0.05) ? round($rawTot) : round($rawTot, 2);
                    $repUpdate['paid_amount'] = (abs($rawPaid - round($rawPaid)) < 0.05) ? round($rawPaid) : round($rawPaid, 2);
                }
                if (!empty($repUpdate)) {
                    $rep->update($repUpdate);
                    $rep->refresh();
                    dispatch(function () use ($rep) {
                        try {
                            TelegramService::updateReportNotification($rep);
                        } catch (\Throwable $e) {
                            Log::warning("Failed to update telegram message for report #{$rep->id}: " . $e->getMessage());
                        }
                    })->afterResponse();
                }
            }
        }

        $integration->refresh();
        $integration->syncWithReports($request->has('kanbanStage'));
        $integration->refresh();

        $stageMoved = $previousKanbanStage !== $integration->kanban_stage;
        $currentReqs = is_array($integration->requisites) ? $integration->requisites : [];
        $currentCard = trim((string) ($currentReqs['cardNumberOrIban'] ?? ''));
        $cardNewlyProvided = $currentCard !== '' && ($previousCard === '' || $previousCard !== $currentCard);

        self::notifyFinanciersRequisitesIfReady($integration, $cardNewlyProvided, $stageMoved);

        \App\Services\ActivityLogger::integration('UPDATED', "Обновлена интеграция #{$integration->id} блогера '{$integration->blogger_name}' (этап: '{$integration->kanban_stage}', статус: '{$integration->status}')", [
            'integration_id' => $integration->id,
            'blogger_name' => $integration->blogger_name,
            'platform' => $integration->platform,
            'project_id' => $integration->project_id,
            'kanban_stage' => $integration->kanban_stage,
            'status' => $integration->status,
            'price_per_slot' => $integration->price_per_slot,
            'slots_count' => $integration->slots_count,
        ]);

        return response()->json($this->formatIntegration($integration));
    }

    public function syncReports(Integration $integration)
    {
        $synced = $integration->syncWithReports();
        return response()->json([
            'success' => true,
            'synced' => $synced,
            'integration' => $this->formatIntegration($integration->fresh()),
        ]);
    }

    public function destroy(Integration $integration)
    {
        $projectId = $integration->project_id;
        $platform = $integration->platform;
        $cleanBloggerName = strtolower(trim(str_replace(['@', '#'], '', $integration->blogger_name)));

        if ($projectId && $cleanBloggerName !== '') {
            $reportsToDelete = Report::where('project_id', $projectId)
                ->where('platform', $platform)
                ->get()
                ->filter(function ($r) use ($cleanBloggerName) {
                    if (!$r->channel_blogger)
                        return false;
                    return strtolower(trim(str_replace(['@', '#'], '', $r->channel_blogger))) === $cleanBloggerName;
                });

            foreach ($reportsToDelete as $rep) {
                try {
                    TelegramService::deleteReportNotification($rep);
                } catch (\Throwable $e) {
                    Log::warning("Failed to delete telegram message for report #{$rep->id}: " . $e->getMessage());
                }
                $rep->delete();
            }
        }

        $delId = $integration->id;
        $delBlogger = $integration->blogger_name;
        $delPlatform = $integration->platform;

        $integration->delete();

        \App\Services\ActivityLogger::integration('DELETED', "Удалена интеграция #{$delId} блогера '{$delBlogger}' (платформа: {$delPlatform})", [
            'integration_id' => $delId,
            'blogger_name' => $delBlogger,
            'platform' => $delPlatform,
            'project_id' => $projectId,
        ]);

        return response()->noContent();
    }

    /**
     * Refresh / fetch subscriber count via InstagramApiService.
     * Updates this integration and syncs to any other integration with the same blogger name on the SAME platform.
     */
    public function refreshSubscribers(Request $request, Integration $integration, InstagramApiService $apiService)
    {
        $rawPlatform = $request->input('platform') ?: ($integration->platform ?? 'Instagram');
        $bloggerName = $request->input('bloggerName');
        $bloggerPageLink = $request->input('bloggerPageLink');
        $handle = $request->input('handle');

        // Check if channel link or handle explicitly belongs to YouTube, Telegram, etc.
        $detectedPlatform = InstagramApiService::detectPlatform($bloggerPageLink)
            ?: InstagramApiService::detectPlatform($integration->blogger_page_link)
            ?: InstagramApiService::detectPlatform($handle);

        $platform = $detectedPlatform ?: $rawPlatform;

        // Check if channel changed compared to stored integration
        $cleanOld = strtolower(trim(str_replace(['@', '#'], '', $integration->blogger_name ?? '')));
        $effectiveNewName = $bloggerName ?: $integration->blogger_name;
        $cleanNew = strtolower(trim(str_replace(['@', '#'], '', $effectiveNewName ?? '')));

        $linkOld = trim($integration->blogger_page_link ?? '');
        $effectiveNewLink = $bloggerPageLink !== null ? trim($bloggerPageLink) : $linkOld;

        $platOld = strtolower($integration->platform ?? '');
        $platNew = strtolower($platform);

        $channelChanged = ($cleanOld !== $cleanNew) || ($linkOld !== $effectiveNewLink) || ($platOld !== $platNew);

        // Pick best identifier based on platform
        // Always prioritize the explicit handle or channel link/name first.
        // For Telegram: NEVER prioritize telegram_username (which is personal contact) over channel link/name!
        if (!empty($handle)) {
            $targetHandle = $handle;
        } elseif (strtolower($platform) === 'telegram') {
            $targetHandle = ($bloggerPageLink ?: $integration->blogger_page_link)
                ?: ($bloggerName ?: $integration->blogger_name)
                ?: ($request->input('telegramUsername') ?: $integration->telegram_username);
        } elseif (strtolower($platform) === 'youtube') {
            $targetHandle = ($bloggerPageLink ?: $integration->blogger_page_link)
                ?: ($bloggerName ?: $integration->blogger_name);
        } else {
            $targetHandle = ($bloggerPageLink ?: $integration->blogger_page_link)
                ?: ($bloggerName ?: $integration->blogger_name)
                ?: ($request->input('telegramUsername') ?: $integration->telegram_username);
        }

        $result = $apiService->fetchSubscriberCount(
            $platform,
            $targetHandle ?? '',
            $channelChanged ? null : $integration->subscribers_count
        );

        if (!$result['success']) {
            return response()->json([
                'success' => false,
                'message' => $result['error'] ?? 'Не удалось получить данные подписчиков',
                'integration' => $this->formatIntegration($integration)
            ], 422);
        }

        $newCount = (int) $result['count'];
        // If channel changed, wipe old history so snapshots from previous channel are removed
        $history = $channelChanged ? [] : ($integration->subscribers_history ?? []);

        if (empty($history)) {
            // Generate initial realistic ramp if it's the first time or channel changed
            $history = InstagramApiService::generateInitialHistory($newCount, $result['source']);
        } else {
            // Check if today's entry already exists
            $today = now()->format('Y-m-d');
            $updatedToday = false;

            foreach ($history as &$entry) {
                if (isset($entry['date']) && $entry['date'] === $today) {
                    $entry['count'] = $newCount;
                    $entry['source'] = $result['source'];
                    $updatedToday = true;
                    break;
                }
            }
            unset($entry);

            if (!$updatedToday) {
                $history[] = [
                    'date' => $today,
                    'count' => $newCount,
                    'source' => $result['source'],
                ];
            }
        }

        // Sort history by date ascending
        usort($history, fn($a, $b) => strcmp($a['date'] ?? '', $b['date'] ?? ''));

        $updatePayload = [
            'subscribers_count' => $newCount,
            'subscribers_updated_at' => now(),
            'subscribers_history' => $history,
        ];

        if ($platform && $platform !== $integration->platform) {
            $updatePayload['platform'] = $platform;
        }
        if ($bloggerName && $bloggerName !== $integration->blogger_name) {
            $updatePayload['blogger_name'] = $bloggerName;
        }
        if ($bloggerPageLink !== null && $bloggerPageLink !== $integration->blogger_page_link) {
            $updatePayload['blogger_page_link'] = $bloggerPageLink;
        }
        if ($request->has('telegramUsername')) {
            $updatePayload['telegram_username'] = $request->input('telegramUsername');
        }

        $integration->update($updatePayload);

        // Sync ONLY with other deals of the SAME blogger on the SAME platform
        $cleanName = strtolower(trim(ltrim($integration->blogger_name, '@#')));
        if ($cleanName) {
            $effectivePlat = strtolower($integration->platform ?? '');
            $otherDeals = Integration::where('id', '!=', $integration->id)->get();
            foreach ($otherDeals as $otherDeal) {
                $otherPlat = strtolower($otherDeal->platform ?? '');
                if (strtolower(trim(ltrim($otherDeal->blogger_name, '@#'))) === $cleanName && $otherPlat === $effectivePlat) {
                    $otherDeal->update([
                        'subscribers_count' => $newCount,
                        'subscribers_updated_at' => now(),
                        'subscribers_history' => $history,
                    ]);
                }
            }
        }

        return response()->json([
            'success' => true,
            'message' => 'Количество подписчиков успешно обновлено!',
            'integration' => $this->formatIntegration($integration->fresh()),
        ]);
    }

    /**
     * Clear / reset subscriber snapshots history.
     */
    public function resetSubscribersHistory(Integration $integration)
    {
        $integration->update([
            'subscribers_count' => null,
            'subscribers_updated_at' => null,
            'subscribers_history' => [],
        ]);

        return response()->json([
            'success' => true,
            'message' => 'История замеров подписчиков успешно очищена',
            'integration' => $this->formatIntegration($integration->fresh()),
        ]);
    }

    /**
     * Add a custom history checkpoint manually.
     */
    public function addSubscriberHistory(Request $request, Integration $integration)
    {
        $request->validate([
            'date' => 'required|date',
            'count' => 'required|integer|min:0',
            'note' => 'nullable|string|max:255',
        ]);

        $date = $request->input('date');
        $count = (int) $request->input('count');
        $note = $request->input('note');

        $history = $integration->subscribers_history ?? [];
        $replaced = false;

        foreach ($history as &$item) {
            if (isset($item['date']) && $item['date'] === $date) {
                $item['count'] = $count;
                $item['source'] = 'manual';
                if ($note)
                    $item['note'] = $note;
                $replaced = true;
                break;
            }
        }
        unset($item);

        if (!$replaced) {
            $history[] = [
                'date' => $date,
                'count' => $count,
                'source' => 'manual',
                'note' => $note,
            ];
        }

        // Sort history by date
        usort($history, fn($a, $b) => strcmp($a['date'] ?? '', $b['date'] ?? ''));

        // If this entry is latest date or today, also update current subscribers_count
        $latestDate = end($history)['date'] ?? null;
        $latestCount = end($history)['count'] ?? $count;

        $updateData = [
            'subscribers_history' => $history,
            'subscribers_count' => $latestCount,
            'subscribers_updated_at' => now(),
        ];

        $integration->update($updateData);

        // Sync to same blogger on the SAME platform
        $cleanName = strtolower(trim(ltrim($integration->blogger_name, '@#')));
        if ($cleanName) {
            $effectivePlat = strtolower($integration->platform ?? '');
            $otherDeals = Integration::where('id', '!=', $integration->id)->get();
            foreach ($otherDeals as $otherDeal) {
                $otherPlat = strtolower($otherDeal->platform ?? '');
                if (strtolower(trim(ltrim($otherDeal->blogger_name, '@#'))) === $cleanName && $otherPlat === $effectivePlat) {
                    $otherDeal->update($updateData);
                }
            }
        }

        return response()->json([
            'success' => true,
            'integration' => $this->formatIntegration($integration->fresh()),
        ]);
    }

    public function saveRequisites(Request $request)
    {
        $rawId = $request->input('integrationId') ?? $request->input('id');

        Log::info('BloggerRequisites save called', [
            'raw_id' => $rawId,
            'full_name' => $request->input('fullName'),
        ]);

        $request->validate([
            'integrationId' => 'required',
            'fullName' => 'required|string|max:255',
            'cardNumberOrIban' => 'required|string|max:255',
            'taxStatus' => 'nullable|string',
            'passportSeriesNumber' => 'nullable|string',
            'pinflOrTin' => 'nullable|string',
            'passportIssueDate' => 'nullable|string',
            'passportIssuedBy' => 'nullable|string',
            'registrationAddress' => 'nullable|string',
            'passportFrontScan' => 'nullable|string',
            'passportBackScan' => 'nullable|string',
            'bankName' => 'nullable|string',
            'bankInn' => 'nullable|string',
            'mfo' => 'nullable|string',
            'transitAccount' => 'nullable|string',
            'recipientName' => 'nullable|string',
            'phone' => 'nullable|string',
            'telegramHandle' => 'nullable|string',
        ]);

        $integration = Integration::resolveByTokenOrId($rawId);

        if (!$integration) {
            return response()->json([
                'message' => 'Интеграция не найдена по указанному токену или ID.',
            ], 404);
        }

        $existingReqsArr = is_array($integration->requisites) ? $integration->requisites : [];
        $existingReqRow = \App\Models\BloggerRequisite::where('integration_id', $integration->id)->first();

        $resolveScan = function (?string $incoming, string $jsonKey, ?string $dbExisting) use ($existingReqsArr): ?string {
            if ($incoming === null || trim($incoming) === '') {
                return null;
            }
            if (MediaController::isMediaUrl($incoming)) {
                $resolved = MediaController::resolveMediaUrlToDataUri($incoming);
                if ($resolved !== null && !MediaController::isMediaUrl($resolved)) {
                    return $resolved;
                }
                if (is_string($dbExisting) && $dbExisting !== '' && !MediaController::isMediaUrl($dbExisting)) {
                    return $dbExisting;
                }
                if (isset($existingReqsArr[$jsonKey]) && is_string($existingReqsArr[$jsonKey]) && !MediaController::isMediaUrl($existingReqsArr[$jsonKey])) {
                    return $existingReqsArr[$jsonKey];
                }
                return null;
            }
            return $incoming;
        };

        $resolvedFrontScan = $resolveScan($request->input('passportFrontScan'), 'passportFrontScan', $existingReqRow?->passport_front_scan);
        $resolvedBackScan = $resolveScan($request->input('passportBackScan'), 'passportBackScan', $existingReqRow?->passport_back_scan);

        $now = now();
        $requisitesRecord = [
            'id' => 'req-' . $integration->id . '-' . time(),
            'integrationId' => (string) $integration->id,
            'bloggerName' => $integration->blogger_name,
            'taxStatus' => $request->input('taxStatus', 'card_transfer'),
            'fullName' => $request->input('fullName'),
            'passportSeriesNumber' => $request->input('passportSeriesNumber'),
            'pinflOrTin' => $request->input('pinflOrTin'),
            'passportIssueDate' => $request->input('passportIssueDate'),
            'passportIssuedBy' => $request->input('passportIssuedBy'),
            'registrationAddress' => $request->input('registrationAddress'),
            'passportFrontScan' => $resolvedFrontScan,
            'passportBackScan' => $resolvedBackScan,
            'cardNumberOrIban' => $request->input('cardNumberOrIban'),
            'bankName' => $request->input('bankName'),
            'bankInn' => $request->input('bankInn'),
            'mfo' => $request->input('mfo'),
            'transitAccount' => $request->input('transitAccount'),
            'recipientName' => $request->input('recipientName') ?: $request->input('fullName'),
            'phone' => $request->input('phone'),
            'telegramHandle' => $request->input('telegramHandle'),
            'submittedAt' => $now->toISOString(),
            'status' => 'submitted',
        ];

        try {
            \App\Models\BloggerRequisite::updateOrCreate(
                ['integration_id' => $integration->id],
                [
                    'blogger_name' => $integration->blogger_name,
                    'tax_status' => $request->input('taxStatus', 'card_transfer'),
                    'full_name' => $request->input('fullName'),
                    'passport_series_number' => $request->input('passportSeriesNumber'),
                    'pinfl_or_tin' => $request->input('pinflOrTin'),
                    'passport_issue_date' => $request->input('passportIssueDate'),
                    'passport_issued_by' => $request->input('passportIssuedBy'),
                    'registration_address' => $request->input('registrationAddress'),
                    'passport_front_scan' => $resolvedFrontScan,
                    'passport_back_scan' => $resolvedBackScan,
                    'card_number_or_iban' => $request->input('cardNumberOrIban'),
                    'bank_name' => $request->input('bankName'),
                    'bank_inn' => $request->input('bankInn'),
                    'mfo' => $request->input('mfo'),
                    'transit_account' => $request->input('transitAccount'),
                    'recipient_name' => $request->input('recipientName') ?: $request->input('fullName'),
                    'phone' => $request->input('phone'),
                    'telegram_handle' => $request->input('telegramHandle'),
                    'status' => 'submitted',
                    'submitted_at' => $now,
                ]
            );
        } catch (\Throwable $e) {
            Log::warning('Could not save to blogger_requisites table: ' . $e->getMessage());
        }

        $updateData = ['requisites' => $requisitesRecord];
        if (in_array($integration->kanban_stage, ['wishlist', 'negotiation', 'negotiations', 'contract', 'requisites_pending', null], true)) {
            $updateData['kanban_stage'] = KanbanColumn::getPrimaryPaymentStageId();
        }

        $integration->update($updateData);

        \App\Services\ActivityLogger::requisites('SAVED', "Сохранены реквизиты блогера '{$integration->blogger_name}' (интеграция #{$integration->id}, получатель: {$requisitesRecord['recipientName']})", [
            'integration_id' => $integration->id,
            'blogger_name' => $integration->blogger_name,
            'recipient' => $requisitesRecord['recipientName'],
            'tax_status' => $requisitesRecord['taxStatus'],
        ]);

        Cache::put("tg_int_req_notified:{$integration->id}", true, 15);
        try {
            \App\Services\TelegramService::sendRequisitesNotification($integration->fresh('project'), $requisitesRecord);
        } catch (\Throwable $e) {
            Log::error('Failed to send Telegram requisites notification: ' . $e->getMessage());
        }

        return response()->json([
            'success' => true,
            'message' => 'Requisites saved successfully',
            'integration' => $this->formatIntegration($integration->fresh()),
            'requisites' => $requisitesRecord,
        ], 200);
    }

    public function getRequisitesArray(): array
    {
        $existingReqs = \App\Models\BloggerRequisite::select([
            'id',
            'integration_id',
            'blogger_name',
            'tax_status',
            'full_name',
            'passport_series_number',
            'pinfl_or_tin',
            'passport_issue_date',
            'passport_issued_by',
            'registration_address',
            DB::raw("CASE WHEN passport_front_scan LIKE 'data:%' THEN '" . MediaController::DATA_URI_PLACEHOLDER . "' ELSE passport_front_scan END as passport_front_scan"),
            DB::raw("CASE WHEN passport_back_scan LIKE 'data:%' THEN '" . MediaController::DATA_URI_PLACEHOLDER . "' ELSE passport_back_scan END as passport_back_scan"),
            'card_number_or_iban',
            'bank_name',
            'bank_inn',
            'mfo',
            'transit_account',
            'recipient_name',
            'phone',
            'telegram_handle',
            'status',
            'submitted_at',
        ])
            ->orderBy('submitted_at', 'desc')
            ->orderBy('id', 'desc')
            ->get();

        $seenIntegrationIds = $existingReqs->pluck('integration_id')->filter()->map(fn($id) => (string) $id)->all();

        $records = $existingReqs->map(function ($req) {
            $frontScan = $req->passport_front_scan;
            if ($frontScan === MediaController::DATA_URI_PLACEHOLDER || MediaController::isDataUri($frontScan)) {
                $frontScan = MediaController::signedUrl('api.media.requisite-scan', [
                    'requisite' => $req->id,
                    'side' => 'front',
                ]);
            }
            $backScan = $req->passport_back_scan;
            if ($backScan === MediaController::DATA_URI_PLACEHOLDER || MediaController::isDataUri($backScan)) {
                $backScan = MediaController::signedUrl('api.media.requisite-scan', [
                    'requisite' => $req->id,
                    'side' => 'back',
                ]);
            }

            return [
                'id' => (string) $req->id,
                'integrationId' => (string) ($req->integration_id ?? ''),
                'bloggerName' => $req->blogger_name ?? '',
                'taxStatus' => $req->tax_status ?? 'card_transfer',
                'fullName' => $req->full_name ?? '',
                'passportSeriesNumber' => $req->passport_series_number ?? '',
                'pinflOrTin' => $req->pinfl_or_tin ?? '',
                'passportIssueDate' => $req->passport_issue_date ?? '',
                'passportIssuedBy' => $req->passport_issued_by ?? '',
                'registrationAddress' => $req->registration_address ?? '',
                'passportFrontScan' => $frontScan,
                'passportBackScan' => $backScan,
                'cardNumberOrIban' => $req->card_number_or_iban ?? '',
                'bankName' => $req->bank_name ?? '',
                'bankInn' => $req->bank_inn ?? '',
                'mfo' => $req->mfo ?? '',
                'transitAccount' => $req->transit_account ?? '',
                'recipientName' => $req->recipient_name ?? $req->full_name ?? '',
                'phone' => $req->phone ?? '',
                'telegramHandle' => $req->telegram_handle ?? '',
                'submittedAt' => $req->submitted_at ? $req->submitted_at->toISOString() : now()->toISOString(),
                'status' => $req->status ?? 'submitted',
            ];
        })->values()->all();

        // Also include any integration requisites not yet in blogger_requisites table
        Integration::whereNotNull('requisites')->orderBy('id')->chunk(50, function ($chunk) use (&$records, $seenIntegrationIds): void {
            foreach ($chunk as $int) {
                $intIdStr = (string) $int->id;
                if (!in_array($intIdStr, $seenIntegrationIds, true) && is_array($int->requisites)) {
                    $r = $this->sanitizeRequisitesScans($int->requisites, (int) $int->id);
                    $records[] = [
                        'id' => $r['id'] ?? ('req-' . $int->id),
                        'integrationId' => $intIdStr,
                        'bloggerName' => $r['bloggerName'] ?? $int->blogger_name,
                        'taxStatus' => $r['taxStatus'] ?? 'card_transfer',
                        'fullName' => $r['fullName'] ?? '',
                        'passportSeriesNumber' => $r['passportSeriesNumber'] ?? '',
                        'pinflOrTin' => $r['pinflOrTin'] ?? '',
                        'passportIssueDate' => $r['passportIssueDate'] ?? '',
                        'passportIssuedBy' => $r['passportIssuedBy'] ?? '',
                        'registrationAddress' => $r['registrationAddress'] ?? '',
                        'passportFrontScan' => $r['passportFrontScan'] ?? null,
                        'passportBackScan' => $r['passportBackScan'] ?? null,
                        'cardNumberOrIban' => $r['cardNumberOrIban'] ?? '',
                        'bankName' => $r['bankName'] ?? '',
                        'bankInn' => $r['bankInn'] ?? '',
                        'mfo' => $r['mfo'] ?? '',
                        'transitAccount' => $r['transitAccount'] ?? '',
                        'recipientName' => $r['recipientName'] ?? $r['fullName'] ?? '',
                        'phone' => $r['phone'] ?? '',
                        'telegramHandle' => $r['telegramHandle'] ?? '',
                        'submittedAt' => $r['submittedAt'] ?? now()->toISOString(),
                        'status' => $r['status'] ?? 'submitted',
                    ];
                }
            }
        });

        return $records;
    }

    public function getRequisites()
    {
        return response()->json($this->getRequisitesArray());
    }

    /**
     * Update schedule, time, responsible PR manager, and publication status for a specific slot.
     */
    public function updateSlotSchedule(Request $request, Integration $integration, int $slotNumber)
    {
        $request->validate([
            'scheduledDate' => 'nullable|string|max:30',
            'scheduledTime' => 'nullable|string|max:20',
            'prManager' => 'nullable|string|max:255',
            'topic' => 'nullable|string|max:1000',
            'notes' => 'nullable|string|max:2000',
            'projectId' => 'nullable|exists:projects,id',
            'platform' => 'nullable|string|in:Telegram,Instagram,YouTube,MAX,TikTok',
            'format' => 'nullable|string|max:100',
            'stage' => 'nullable|string|in:planned,review,published',
            'isPublished' => 'nullable|boolean',
            'publishedUrl' => 'nullable|string|max:2000',
            'publishedAt' => 'nullable|string|max:50',
        ]);

        $slotNum = max(1, $slotNumber);
        $slotsCount = max((int) ($integration->slots_count ?: 1), $slotNum);
        $rawConfig = is_array($integration->slots_config) ? $integration->slots_config : [];

        $normalizedSlots = [];
        for ($i = 1; $i <= $slotsCount; $i++) {
            $found = null;
            foreach ($rawConfig as $item) {
                if (is_array($item) && isset($item['slot']) && (int) $item['slot'] === $i) {
                    $found = $item;
                    break;
                }
            }
            if (!$found && isset($rawConfig[$i - 1]) && is_array($rawConfig[$i - 1])) {
                $found = $rawConfig[$i - 1];
            }

            $defaultPlatform = $found['platform'] ?? $integration->platform ?? 'Instagram';
            $defaultFormat = $found['format'] ?? match ($defaultPlatform) {
                'Instagram' => 'Stories',
                'Telegram' => 'Post',
                'YouTube' => 'Shorts',
                'TikTok' => 'VideoPost',
                default => 'Post',
            };

            $existingIsPub = !empty($found['isPublished']) || !empty($found['publishedUrl']);
            $existingStage = $found['stage'] ?? ($existingIsPub ? 'published' : 'planned');

            $slotObj = array_merge($found ?? [], [
                'slot' => $i,
                'platform' => $defaultPlatform,
                'format' => $defaultFormat,
                'projectId' => $found['projectId'] ?? (string) $integration->project_id,
                'stage' => in_array($existingStage, ['planned', 'review', 'published'], true) ? $existingStage : 'planned',
            ]);

            if ($i === $slotNum) {
                if ($request->has('scheduledDate')) {
                    $val = trim((string) $request->input('scheduledDate', ''));
                    $slotObj['scheduledDate'] = $val !== '' ? substr($val, 0, 10) : null;
                }
                if ($request->has('scheduledTime')) {
                    $val = trim((string) $request->input('scheduledTime', ''));
                    $slotObj['scheduledTime'] = $val !== '' ? substr($val, 0, 5) : null;
                }
                if ($request->has('prManager')) {
                    $val = trim((string) $request->input('prManager', ''));
                    $slotObj['prManager'] = $val !== '' ? $val : null;
                }
                if ($request->has('topic')) {
                    $val = trim((string) $request->input('topic', ''));
                    $slotObj['topic'] = $val !== '' ? $val : null;
                }
                if ($request->has('notes')) {
                    $val = trim((string) $request->input('notes', ''));
                    $slotObj['notes'] = $val !== '' ? $val : null;
                }
                if ($request->filled('projectId')) {
                    $slotObj['projectId'] = (string) $request->input('projectId');
                }
                if ($request->filled('platform')) {
                    $slotObj['platform'] = $request->input('platform');
                }
                if ($request->filled('format')) {
                    $slotObj['format'] = $request->input('format');
                }
                if ($request->has('publishedUrl')) {
                    $val = trim((string) $request->input('publishedUrl', ''));
                    if ($val !== '' && MediaController::isMediaUrl($val)) {
                        $resolved = MediaController::resolveMediaUrlToDataUri($val);
                        $val = $resolved ?: (is_string($found['publishedUrl'] ?? null) ? $found['publishedUrl'] : '');
                    } elseif ($val !== '' && !preg_match('~^https?://~i', $val) && !str_starts_with($val, 'data:image/')) {
                        $val = 'https://' . ltrim($val, '/');
                    }
                    $slotObj['publishedUrl'] = $val !== '' ? $val : null;
                }

                if ($request->filled('stage')) {
                    $newStage = $request->input('stage');
                    $slotObj['stage'] = $newStage;
                    if ($newStage === 'published') {
                        $slotObj['isPublished'] = true;
                    } else {
                        $slotObj['isPublished'] = $request->has('isPublished') ? (bool) $request->boolean('isPublished') : false;
                    }
                } elseif ($request->has('isPublished')) {
                    $slotObj['isPublished'] = (bool) $request->boolean('isPublished');
                    if ($slotObj['isPublished']) {
                        $slotObj['stage'] = 'published';
                    } elseif (($slotObj['stage'] ?? '') === 'published') {
                        $slotObj['stage'] = 'planned';
                    }
                } elseif (!empty($slotObj['publishedUrl'])) {
                    $slotObj['isPublished'] = true;
                    $slotObj['stage'] = 'published';
                }

                if ($request->has('publishedAt')) {
                    $val = trim((string) $request->input('publishedAt', ''));
                    $slotObj['publishedAt'] = $val !== '' ? $val : null;
                }

                if (!empty($slotObj['isPublished']) && empty($slotObj['publishedAt'])) {
                    $schedDate = $slotObj['scheduledDate'] ?? null;
                    $schedTime = $slotObj['scheduledTime'] ?? '12:00';
                    if ($schedDate && $schedDate <= now()->format('Y-m-d')) {
                        $slotObj['publishedAt'] = "{$schedDate}T{$schedTime}:00";
                    } else {
                        $slotObj['publishedAt'] = now()->toISOString();
                    }
                } elseif (array_key_exists('isPublished', $slotObj) && $slotObj['isPublished'] === false) {
                    $slotObj['publishedUrl'] = null;
                    $slotObj['publishedAt'] = null;
                }
            }

            $normalizedSlots[] = $slotObj;
        }

        $integration->slots_config = $normalizedSlots;
        if ($slotsCount > (int) $integration->slots_count) {
            $integration->slots_count = $slotsCount;
        }
        $integration->save();

        // Sync with BloggerSubmission so Dashboard "По выходу" & Blogger Cabinet stay 100% unified
        $targetSlot = $normalizedSlots[$slotNum - 1];
        $sub = \App\Models\BloggerSubmission::where('integration_id', $integration->id)->first();
        $slotKey = "slot_{$slotNum}";

        if (!empty($targetSlot['isPublished']) || !empty($targetSlot['publishedUrl'])) {
            $subData = $sub ? ($sub->data ?? []) : [];
            $effectiveUrl = !empty($targetSlot['publishedUrl'])
                ? $targetSlot['publishedUrl']
                : ($subData[$slotKey] ?? null);
            if ($effectiveUrl !== null && trim((string) $effectiveUrl) !== '') {
                $subData[$slotKey] = $effectiveUrl;
            }
            $subData["{$slotKey}_submitted_at"] = $targetSlot['publishedAt'] ?? ($subData["{$slotKey}_submitted_at"] ?? now()->toISOString());
            if (!empty($targetSlot['scheduledDate'])) {
                $subData["{$slotKey}_scheduled_date"] = $targetSlot['scheduledDate'];
            }
            if (!empty($targetSlot['scheduledTime'])) {
                $subData["{$slotKey}_scheduled_time"] = $targetSlot['scheduledTime'];
            }

            $sub = \App\Models\BloggerSubmission::updateOrCreate(
                ['integration_id' => $integration->id],
                [
                    'status' => 'approved',
                    'submitted_at' => $sub?->submitted_at ?? now(),
                    'data' => $subData,
                ]
            );
        } elseif (array_key_exists('isPublished', $targetSlot) && $targetSlot['isPublished'] === false && $sub) {
            $subData = $sub->data ?? [];
            unset($subData[$slotKey], $subData["{$slotKey}_submitted_at"]);
            if (!empty($targetSlot['scheduledDate'])) {
                $subData["{$slotKey}_scheduled_date"] = $targetSlot['scheduledDate'];
            }
            if (!empty($targetSlot['scheduledTime'])) {
                $subData["{$slotKey}_scheduled_time"] = $targetSlot['scheduledTime'];
            }
            $sub->update(['data' => $subData]);
        } elseif ($sub) {
            $subData = $sub->data ?? [];
            if (array_key_exists('scheduledDate', $targetSlot)) {
                $subData["{$slotKey}_scheduled_date"] = $targetSlot['scheduledDate'];
            }
            if (array_key_exists('scheduledTime', $targetSlot)) {
                $subData["{$slotKey}_scheduled_time"] = $targetSlot['scheduledTime'];
            }
            $sub->update(['data' => $subData]);
        }

        $schedInfo = ($targetSlot['scheduledDate'] ?? 'не задана') . (!empty($targetSlot['scheduledTime']) ? ' ' . $targetSlot['scheduledTime'] : '');
        \App\Services\ActivityLogger::integration(
            'SLOT_SCHEDULED',
            "Обновлен график слота #{$slotNum} блогера '{$integration->blogger_name}' (дата: {$schedInfo}, ответственный: " . ($targetSlot['prManager'] ?? '—') . ")",
            [
                'integration_id' => $integration->id,
                'slot_number' => $slotNum,
                'scheduled_date' => $targetSlot['scheduledDate'] ?? null,
                'scheduled_time' => $targetSlot['scheduledTime'] ?? null,
                'pr_manager' => $targetSlot['prManager'] ?? null,
                'is_published' => $targetSlot['isPublished'] ?? false,
            ]
        );

        return response()->json([
            'success' => true,
            'integration' => $this->formatIntegration($integration->fresh()),
            'submission' => $sub ? app(BloggerSubmissionController::class)->formatSubmission($sub) : null,
        ]);
    }

    public function pay(Request $request, Integration $integration)
    {
        $validated = $request->validate([
            'receipt' => 'nullable|string',
            'date' => 'nullable|date',
            'comments' => 'nullable|string|max:2000',
            'amount' => 'nullable|numeric|gt:0|max:1000000000',
            'lang' => 'nullable|string|in:ru,uz,en',
        ]);

        $authUser = app(\App\Services\AuthService::class)->resolveUserFromRequest($request);
        $actorName = $authUser ? ($authUser->name ?: $authUser->email) : 'Financier';

        $rawIncoming = isset($validated['receipt']) ? trim((string) $validated['receipt']) : '';
        if ($rawIncoming !== '' && MediaController::isMediaUrl($rawIncoming)) {
            $rawIncoming = MediaController::resolveMediaUrlToDataUri($rawIncoming) ?? '';
        }
        if ($rawIncoming !== '' && OtherPaymentOrderController::normalizeImageReceipt($rawIncoming) === null) {
            return response()->json([
                'message' => 'Допускаются только изображения чеков (JPG, PNG, WebP).',
            ], 422);
        }

        $cachedReceipt = Cache::get("tg_int_receipt:{$integration->id}");
        $receipt = ($rawIncoming !== '' ? OtherPaymentOrderController::normalizeImageReceipt($rawIncoming) : null)
            ?: (is_string($cachedReceipt) ? OtherPaymentOrderController::normalizeImageReceipt($cachedReceipt) : null);

        if (!$receipt) {
            return response()->json([
                'message' => 'Обязательно прикрепите фото чека для подтверждения оплаты.',
            ], 422);
        }

        if (TelegramService::getIntegrationAmountDue($integration) <= 0) {
            return response()->json([
                'message' => 'Эта интеграция уже полностью оплачена либо у неё не указан бюджет.',
            ], 422);
        }

        $cachedAmount = (float) Cache::get("tg_int_amount:{$integration->id}", 0);
        $overrideAmount = array_key_exists('amount', $validated) && $validated['amount'] !== null
            ? round((float) $validated['amount'], 2)
            : ($cachedAmount > 0 ? round($cachedAmount, 2) : null);

        $result = self::completePaidIntegration($integration, $receipt, $actorName, [
            'date' => $validated['date'] ?? null,
            'comments' => $validated['comments'] ?? null,
            'amount' => $overrideAmount,
            'lang' => $validated['lang'] ?? 'ru',
        ]);

        if (!empty($result['alreadyPaid'])) {
            return response()->json([
                'message' => 'Эта интеграция уже была оплачена ранее.',
            ], 422);
        }

        Cache::forget("tg_int_receipt:{$integration->id}");
        Cache::forget("tg_int_amount:{$integration->id}");
        Cache::forget("tg_int_commission:{$integration->id}");

        return response()->json([
            'integration' => $this->formatIntegration($result['integration']),
            'report' => app(OtherPaymentOrderController::class)->formatReportItem($result['report']),
        ]);
    }

    /**
     * Complete a Kanban integration payout with a verified receipt photo:
     * creates a Report (full or remaining), syncs Integration amounts/stage -> paid_in_progress,
     * and notifies Financiers & creator via bot DM (never into groups).
     *
     * @return array{integration: Integration, report: Report}
     */
    public static function completePaidIntegration(
        Integration $integration,
        string $receipt,
        string $actorName,
        array $options = []
    ): array {
        $txResult = DB::transaction(function () use ($integration, $receipt, $actorName, $options): array {
            $locked = Integration::whereKey($integration->id)->lockForUpdate()->first();
            if (!$locked) {
                throw new \RuntimeException("Integration #{$integration->id} not found.");
            }
            $locked->loadMissing('project');

            $total = (float) ($locked->total_amount ?? 0);
            $slotsCount = max(1, (int) ($locked->slots_count ?? 1));
            if ($total <= 0) {
                $total = (float) ($locked->price_per_slot ?? 0) * $slotsCount;
            }
            $alreadyPaid = max(0.0, (float) ($locked->paid_amount ?? 0));
            $paidSlotsBefore = max(0, (int) ($locked->paid_slots_count ?? 0));
            $amountDue = max(0.0, round($total - $alreadyPaid, 2));

            if ($amountDue <= 0.0) {
                return [
                    'alreadyPaid' => true,
                    'integration' => $locked,
                    'report' => null,
                    'amountDue' => 0.0,
                ];
            }

            $finalPayAmount = (array_key_exists('amount', $options) && $options['amount'] !== null && (float) $options['amount'] > 0)
                ? round((float) $options['amount'], 2)
                : $amountDue;

            $isRemaining = ($alreadyPaid > 0 && $total > $alreadyPaid);
            $isPartialPrepaid = (!$isRemaining && $finalPayAmount < ($total - 0.01));
            $pricePerSlot = (float) ($locked->price_per_slot ?: ($slotsCount > 0 ? round($total / $slotsCount, 2) : $amountDue));

            $commission = 0.0;
            if ($finalPayAmount > $amountDue + 0.01) {
                $commission = round($finalPayAmount - $amountDue, 2);
            }

            if ($isRemaining) {
                $paymentType = 'remaining';
                $reportSlotsCount = 0;
                $remainingSlots = max(1, $slotsCount - $paidSlotsBefore);
                $netNow = max(0.0, $finalPayAmount - $commission);
                $paySlotsNow = ($pricePerSlot > 0 && $netNow < ($amountDue - 0.01))
                    ? max(1, min($remainingSlots, (int) round($netNow / $pricePerSlot)))
                    : $remainingSlots;
                $reportTotalAmount = $finalPayAmount;
            } elseif ($isPartialPrepaid) {
                $paymentType = 'prepaid';
                $reportSlotsCount = $slotsCount;
                if ($slotsCount > 1 && $pricePerSlot > 0) {
                    $paySlotsNow = max(1, min($slotsCount - 1, (int) round($finalPayAmount / $pricePerSlot)));
                } else {
                    $paySlotsNow = 0;
                }
                $reportTotalAmount = $total;
            } else {
                $paymentType = 'full';
                $reportSlotsCount = $slotsCount;
                $paySlotsNow = $slotsCount;
                $reportTotalAmount = round($total + $commission, 2);
            }

            $reqs = is_array($locked->requisites) ? $locked->requisites : [];
            if (empty($reqs)) {
                $reqModel = \App\Models\BloggerRequisite::where('integration_id', $locked->id)->first();
                if ($reqModel) {
                    $reqs = [
                        'recipientName' => $reqModel->recipient_name ?: $reqModel->full_name,
                        'fullName' => $reqModel->full_name,
                        'cardNumberOrIban' => $reqModel->card_number_or_iban,
                    ];
                }
            }
            $recipient = trim((string) ($reqs['recipientName'] ?? $reqs['fullName'] ?? $locked->blogger_name ?? ''));
            $card = trim((string) ($reqs['cardNumberOrIban'] ?? ''));
            $extraComment = !empty($options['comments']) ? trim((string) $options['comments']) : '';

            $commentParts = array_filter([
                $recipient !== '' ? "Кому: {$recipient}" : null,
                $card !== '' ? "Карта/счёт: {$card}" : null,
                $commission > 0 ? ('Комиссия банка: ' . number_format($commission, 0, '.', ' ') . ' UZS') : null,
                $extraComment !== '' ? $extraComment : null,
            ]);

            $reportCreator = !empty(trim((string) ($locked->created_by ?? '')))
                ? trim((string) $locked->created_by)
                : $actorName;

            $report = Report::create([
                'payment_type' => $paymentType,
                'date' => !empty($options['date']) ? $options['date'] : now()->format('Y-m-d'),
                'project_id' => $locked->project_id,
                'destination' => $locked->referral_link ?: null,
                'channel_blogger' => $locked->blogger_name,
                'blogger_page_link' => $locked->blogger_page_link,
                'platform' => $locked->platform,
                'slots_count' => $reportSlotsCount,
                'paid_slots_count' => $paySlotsNow,
                'price_per_slot' => $pricePerSlot,
                'total_amount' => $reportTotalAmount,
                'paid_amount' => $finalPayAmount,
                'commission' => $commission,
                'comments' => implode(' | ', $commentParts),
                'slots_config' => $locked->slots_config,
                'receipt' => $receipt,
                'created_by' => $reportCreator,
            ]);
            $report->load('project');

            $locked->syncWithReports();
            $locked->refresh();
            $prePaymentStages = array_values(array_unique(array_merge(
                ['wishlist', 'negotiation', 'requisites_pending', 'ready_for_payment'],
                KanbanColumn::getPaymentReadyStageIds()
            )));
            if (empty($locked->kanban_stage) || in_array($locked->kanban_stage, $prePaymentStages, true)) {
                $locked->kanban_stage = 'paid_in_progress';
            }
            $locked->status = 'active';
            $locked->saveQuietly();
            $locked->load('project');

            return [
                'alreadyPaid' => false,
                'integration' => $locked,
                'report' => $report,
                'amountDue' => $finalPayAmount,
            ];
        });

        if (!empty($txResult['alreadyPaid'])) {
            return $txResult;
        }

        $integration = $txResult['integration'];
        $report = $txResult['report'];
        $amountDue = $txResult['amountDue'];

        TelegramService::dispatchCompletedReportDelivery($report, $receipt, (string) ($options['lang'] ?? 'ru'), $report->created_by ?: $actorName);

        try {
            TelegramService::clearTargetNotificationKeyboards('integration', (int) $integration->id);
            TelegramService::sendIntegrationPaidNotification($integration, $report, $actorName);
        } catch (\Throwable $e) {
            Log::warning('Failed to send integration paid DM: ' . $e->getMessage());
        }

        \App\Services\ActivityLogger::report(
            'INTEGRATION_PAID',
            "Оплачена интеграция #INT-{$integration->id} ({$integration->blogger_name}, {$amountDue}, {$actorName})",
            [
                'integration_id' => $integration->id,
                'report_id' => $report->id,
                'amount' => $amountDue,
                'actor' => $actorName,
            ]
        );

        return [
            'integration' => $integration,
            'report' => $report,
        ];
    }

    /**
     * Dispatch Telegram DM to verified Financiers when an integration has requisites ready for payment.
     */
    protected static function notifyFinanciersRequisitesIfReady(
        Integration $integration,
        bool $cardNewlyProvided = false,
        bool $stageChanged = false
    ): void {
        $isPaymentReadyStage = KanbanColumn::isPaymentReadyStage($integration->kanban_stage);

        if ($integration->status === 'completed' || !$isPaymentReadyStage) {
            if ($stageChanged) {
                Cache::forget("tg_int_req_notified:{$integration->id}");
                try {
                    TelegramService::clearTargetNotificationKeyboards('integration', (int) $integration->id);
                } catch (\Throwable $e) {
                    Log::warning('Failed to clear Telegram requisites keyboards on stage move: ' . $e->getMessage());
                }
            }
            return;
        }

        if (!$cardNewlyProvided && !$stageChanged) {
            return;
        }

        $reqs = is_array($integration->requisites) && !empty($integration->requisites['cardNumberOrIban'])
            ? $integration->requisites
            : null;
        if (!$reqs) {
            $reqModel = \App\Models\BloggerRequisite::where('integration_id', $integration->id)->first();
            if ($reqModel && !empty($reqModel->card_number_or_iban)) {
                $reqs = [
                    'taxStatus' => $reqModel->tax_status ?? 'card_transfer',
                    'fullName' => $reqModel->full_name,
                    'recipientName' => $reqModel->recipient_name ?: $reqModel->full_name,
                    'cardNumberOrIban' => $reqModel->card_number_or_iban,
                    'bankName' => $reqModel->bank_name,
                    'bankInn' => $reqModel->bank_inn,
                    'mfo' => $reqModel->mfo,
                    'transitAccount' => $reqModel->transit_account,
                    'pinflOrTin' => $reqModel->pinfl_or_tin,
                    'passportSeriesNumber' => $reqModel->passport_series_number,
                    'registrationAddress' => $reqModel->registration_address,
                    'passportFrontScan' => $reqModel->passport_front_scan,
                    'passportBackScan' => $reqModel->passport_back_scan,
                    'phone' => $reqModel->phone,
                    'telegramHandle' => $reqModel->telegram_handle,
                ];
            }
        }

        if (!$reqs || empty($reqs['cardNumberOrIban'])) {
            return;
        }

        if (!Cache::add("tg_int_req_notified:{$integration->id}", true, 15)) {
            return;
        }

        try {
            TelegramService::sendRequisitesNotification($integration->fresh('project'), $reqs);
        } catch (\Throwable $e) {
            Log::error('Failed to send Telegram requisites DM to financiers: ' . $e->getMessage());
        }
    }
}
