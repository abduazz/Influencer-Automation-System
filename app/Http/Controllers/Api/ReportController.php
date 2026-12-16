<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\Report;
use App\Models\Integration;
use App\Models\KanbanColumn;
use App\Services\TelegramService;
use Illuminate\Http\Request;
use App\Services\SubdomainService;
use Illuminate\Support\Str;

class ReportController extends Controller
{
    public function formatReport(Report $report, ?\App\Models\Project $project = null): array
    {
        $resolvedProject = $project ?? ($report->relationLoaded('project') ? $report->project : ($report->project_id ? $report->project : null));
        $prefix = !empty($resolvedProject?->prefix) ? strtoupper(trim((string) $resolvedProject->prefix)) : null;
        $formattedId = $prefix ? "#{$prefix}-{$report->id}" : "#{$report->id}";

        $receiptUrls = [];
        foreach (array_values($report->receipts) as $idx => $item) {
            if (!is_string($item) || $item === '') {
                continue;
            }
            if (MediaController::isDataUri($item)) {
                $receiptUrls[] = MediaController::signedUrl('api.media.report-receipt', [
                    'report' => $report->id,
                    'index' => $idx,
                ]);
            } else {
                $receiptUrls[] = $item;
            }
        }

        $receiptSummary = null;
        if (count($receiptUrls) === 1) {
            $receiptSummary = $receiptUrls[0];
        } elseif (count($receiptUrls) > 1) {
            $receiptSummary = json_encode($receiptUrls);
        }

        $slotsConfig = is_array($report->slots_config) ? $report->slots_config : [];
        foreach ($slotsConfig as $idx => $slotItem) {
            if (is_array($slotItem) && isset($slotItem['publishedUrl']) && MediaController::isDataUri($slotItem['publishedUrl'])) {
                $slotNum = isset($slotItem['slot']) ? (int) $slotItem['slot'] : ($idx + 1);
                $slotsConfig[$idx]['publishedUrl'] = MediaController::signedUrl('api.media.report-slot', [
                    'report' => $report->id,
                    'slot' => $slotNum,
                ]);
            }
        }

        return [
            'id' => (string) $report->id,
            'formattedId' => $formattedId,
            'date' => $report->date ? \Carbon\Carbon::parse($report->date)->format('Y-m-d') : '',
            'projectId' => $report->project_id ? (string) $report->project_id : null,
            'projectName' => $resolvedProject?->name ?? '',
            'destination' => $report->destination,
            'channelBlogger' => $report->channel_blogger,
            'bloggerPageLink' => $report->blogger_page_link,
            'platform' => $report->platform,
            'slotsCount' => $report->slots_count,
            'paidSlotsCount' => $report->paid_slots_count,
            'pricePerSlot' => (float) $report->price_per_slot,
            'paidAmount' => (float) $report->paid_amount,
            'commission' => (float) ($report->commission ?? 0),
            'totalAmount' => (float) $report->total_amount,
            'comments' => $report->comments ?? '',
            'slotsConfig' => $slotsConfig,
            'paymentType' => $report->payment_type,
            'receipt' => $receiptSummary,
            'receipts' => $receiptUrls,
            'telegramMessageUrl' => $report->telegram_message_url ?? null,
            'telegramDuplicateMessageUrl' => $report->telegram_duplicate_message_url ?? null,
            'createdBy' => $report->created_by,
        ];
    }

    public function getItemsArray(?Request $request = null, $preloadedProjects = null): array
    {
        $request = $request ?? request();
        $scopedProjectIds = SubdomainService::getScopedProjectIds($request);
        $projectsById = ($preloadedProjects ?? \App\Models\Project::all())->keyBy('id');

        $query = Report::query()->latest('date')->orderByDesc('id');

        if ($scopedProjectIds !== null) {
            $query->where(function ($q) use ($scopedProjectIds, $request) {
                $q->whereIn('project_id', $scopedProjectIds);
                $subdomain = SubdomainService::resolve($request);
                if ($subdomain === null || $subdomain === '1') {
                    $q->orWhereNull('project_id');
                }
            });
        }

        $items = [];
        $query->chunk(50, function ($chunk) use (&$items, $projectsById): void {
            foreach ($chunk as $report) {
                $project = $report->project_id ? $projectsById->get($report->project_id) : null;
                $items[] = $this->formatReport($report, $project);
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
        try {
            if ($request->input('projectId') === '') {
                $request->merge(['projectId' => null]);
            }

            $validated = $request->validate([
                'paymentType' => 'nullable|string|in:prepaid,full,other,remaining',
                'date' => 'required|date',
                'projectId' => 'nullable|exists:projects,id',
                'destination' => 'required_if:paymentType,other|nullable|string|max:255',
                'channelBlogger' => 'required_unless:paymentType,other|nullable|string|max:255',
                'bloggerPageLink' => 'required_unless:paymentType,other|nullable|string',
                'platform' => 'required_unless:paymentType,other|nullable|in:Telegram,Instagram,YouTube,MAX,TikTok',
                'slotsCount' => 'required_unless:paymentType,other|nullable|integer|min:0',
                'paidSlotsCount' => 'required_unless:paymentType,other|nullable|integer|min:0',
                'pricePerSlot' => 'required_unless:paymentType,other|nullable|numeric|gt:0',
                'comments' => 'nullable|string',
                'slotsConfig' => 'nullable|array',
                'amount' => 'required_if:paymentType,other|nullable|numeric|gt:0',
                'commission' => 'nullable|numeric|min:0|max:1000000000',
                'receipt' => 'nullable|string',
                'receipts' => 'nullable|array',
                'receipts.*' => 'nullable|string',
                'lang' => 'nullable|string|in:ru,en,uz',
                'integrationId' => 'nullable|string',
                'createdBy' => 'nullable|string',
            ], [
                'pricePerSlot.gt' => 'Сумма не должна быть равна нулю.',
                'amount.gt' => 'Сумма не должна быть равна нулю.',
            ]);

            $paymentType = $request->input('paymentType', 'prepaid');

            $actorEmail = $request->header('X-User-Email');
            $actorUser = $actorEmail
                ? \App\Models\User::where('email', strtolower(trim($actorEmail)))->first()
                : null;

            $createdByName = $request->input('createdBy');
            if (empty($createdByName) && $actorEmail) {
                $createdByName = $actorUser ? $actorUser->name : $actorEmail;
            }

            if ($paymentType !== 'other' && $request->filled('integrationId')) {
                $linkedInt = Integration::find($request->input('integrationId'));
                $cleanBloggerInput = trim(str_replace(['@', '#'], '', (string) ($request->channelBlogger ?? '')));
                if (
                    $linkedInt &&
                    !empty(trim((string) ($linkedInt->created_by ?? ''))) &&
                    ($cleanBloggerInput === '' || Integration::bloggerNamesMatch($linkedInt->blogger_name, $cleanBloggerInput))
                ) {
                    $createdByName = trim((string) $linkedInt->created_by);
                }
            }

            $receipts = [];
            if ($request->has('receipts') && is_array($request->input('receipts'))) {
                $receipts = array_values(array_filter($request->input('receipts'), fn($r) => !empty($r) && is_string($r)));
            }
            if (empty($receipts) && $request->filled('receipt')) {
                $rawReceipt = $request->input('receipt');
                $trimmed = trim($rawReceipt);
                if (str_starts_with($trimmed, '[') && str_ends_with($trimmed, ']')) {
                    $decoded = json_decode($trimmed, true);
                    if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                        $receipts = array_values(array_filter($decoded, fn($r) => !empty($r) && is_string($r)));
                    } else {
                        $receipts = [$rawReceipt];
                    }
                } else {
                    $receipts = [$rawReceipt];
                }
            }

            // Resolve any signed /api/media/ URLs back to their stored data URIs, and strictly keep only photo/image files
            $receipts = array_values(array_filter(array_map(function ($r) {
                if (!is_string($r) || empty($r)) {
                    return null;
                }
                if (MediaController::isMediaUrl($r)) {
                    $resolved = MediaController::resolveMediaUrlToDataUri($r);
                    if ($resolved !== null) {
                        return $resolved;
                    }
                }
                return $r;
            }, $receipts), function ($r) {
                if (!is_string($r) || empty($r))
                    return false;
                if (str_starts_with($r, 'data:')) {
                    return str_starts_with(strtolower($r), 'data:image/');
                }
                return !preg_match('/\.pdf(\?.*)?$/i', $r);
            }));

            $receiptToStore = null;
            if (count($receipts) === 1) {
                $receiptToStore = $receipts[0];
            } elseif (count($receipts) > 1) {
                $receiptToStore = json_encode($receipts);
            }

            $commission = max(0, round((float) ($request->input('commission') ?? 0), 2));

            $reportData = [
                'payment_type' => $paymentType,
                'date' => $request->date,
                'project_id' => $request->projectId ?: null,
                'destination' => $request->destination ?: null,
                'comments' => $request->comments,
                'receipt' => $receiptToStore,
                'commission' => $commission,
                'created_by' => $createdByName,
            ];

            if ($paymentType === 'other') {
                $amount = round((float) $request->input('amount') + $commission, 2);
                $reportData['total_amount'] = $amount;
                $reportData['paid_amount'] = $amount;
                $reportData['price_per_slot'] = $amount;
                $reportData['slots_count'] = 1;
                $reportData['paid_slots_count'] = 1;
                $reportData['channel_blogger'] = null;
                $reportData['blogger_page_link'] = null;
                $reportData['platform'] = null;
                $reportData['slots_config'] = null;
            } else {
                $reportData['channel_blogger'] = $request->channelBlogger;
                $reportData['blogger_page_link'] = $request->bloggerPageLink;
                $reportData['platform'] = $request->platform;
                $reportData['slots_count'] = $request->slotsCount;
                $reportData['paid_slots_count'] = $request->paidSlotsCount;
                $reportData['price_per_slot'] = $request->pricePerSlot;
                $reportData['slots_config'] = $request->slotsConfig;

                $baseTotal = null;
                if ($request->has('totalAmount') && $request->totalAmount !== null && $request->totalAmount !== '') {
                    $raw = (float) $request->totalAmount;
                    if ($raw > 0) {
                        $baseTotal = (abs($raw - round($raw)) < 0.05) ? round($raw) : round($raw, 2);
                    }
                }
                if ($baseTotal === null && (float) ($request->pricePerSlot ?? 0) > 0) {
                    $baseTotal = round((float) $request->pricePerSlot * (int) ($request->slotsCount ?? 1), 2);
                }

                $basePaid = null;
                if ($request->has('paidAmount') && $request->paidAmount !== null && $request->paidAmount !== '') {
                    $raw = (float) $request->paidAmount;
                    if ($raw > 0) {
                        $basePaid = (abs($raw - round($raw)) < 0.05) ? round($raw) : round($raw, 2);
                    }
                }
                if ($basePaid === null) {
                    if ($paymentType === 'full' && $baseTotal !== null) {
                        $basePaid = $baseTotal;
                    } elseif ((float) ($request->pricePerSlot ?? 0) > 0 && (int) ($request->paidSlotsCount ?? 0) > 0) {
                        $basePaid = round((float) $request->pricePerSlot * (int) $request->paidSlotsCount, 2);
                    }
                }

                if ($baseTotal !== null) {
                    $reportData['total_amount'] = round($baseTotal + $commission, 2);
                }
                if ($basePaid !== null) {
                    $reportData['paid_amount'] = round($basePaid + $commission, 2);
                } elseif ($paymentType === 'full' && !empty($reportData['total_amount'])) {
                    $reportData['paid_amount'] = $reportData['total_amount'];
                }
            }

            if ($commission > 0) {
                $commNote = 'Комиссия банка: ' . number_format($commission, 0, '.', ' ') . ' UZS';
                $existingComment = trim((string) ($reportData['comments'] ?? ''));
                if ($existingComment === '' || !str_contains($existingComment, 'Комиссия банка')) {
                    $reportData['comments'] = $existingComment !== '' ? "{$existingComment} | {$commNote}" : $commNote;
                }
            }

            $report = Report::create($reportData);

            if ($request->filled('integrationId')) {
                $submittedIntId = (int) $request->input('integrationId');
                if ($submittedIntId > 0) {
                    \Illuminate\Support\Facades\Cache::forget("tg_int_receipt:{$submittedIntId}");
                    \Illuminate\Support\Facades\Cache::forget("tg_int_amount:{$submittedIntId}");
                    \Illuminate\Support\Facades\Cache::forget("tg_int_commission:{$submittedIntId}");
                }
            }

            $cabinetToken = null;

            // Auto-create or merge Integration records for each allocated project
            if ($paymentType !== 'other') {
                $cleanBloggerName = trim(str_replace(['@', '#'], '', $report->channel_blogger));

                // Group slots by projectId
                $projectGroups = [];
                if (!empty($report->slots_config) && is_array($report->slots_config)) {
                    foreach ($report->slots_config as $slot) {
                        $pId = !empty($slot['projectId']) ? (string) $slot['projectId'] : null;
                        if ($pId !== null) {
                            if (!isset($projectGroups[$pId])) {
                                $projectGroups[$pId] = [
                                    'slots_count' => 0,
                                    'slots_config' => [],
                                ];
                            }
                            $projectGroups[$pId]['slots_count']++;
                            $projectGroups[$pId]['slots_config'][] = $slot;
                        }
                    }
                }

                // Fallback to single project_id if no per-slot project was specified
                if (empty($projectGroups)) {
                    $fallbackProjId = $report->project_id;
                    if (!$fallbackProjId && $request->filled('integrationId')) {
                        $int = Integration::find($request->input('integrationId'));
                        if ($int && $int->project_id && (empty($cleanBloggerName) || Integration::bloggerNamesMatch($int->blogger_name, $cleanBloggerName))) {
                            $fallbackProjId = $int->project_id;
                        }
                    }
                    if ($fallbackProjId !== null) {
                        $projectGroups[(string) $fallbackProjId] = [
                            'slots_count' => $report->slots_count ?? 1,
                            'slots_config' => $report->slots_config ?? [],
                        ];
                    }
                }

                foreach ($projectGroups as $targetProjectId => $group) {
                    $existingIntegration = null;
                    if ($request->filled('integrationId')) {
                        $candidate = Integration::find($request->input('integrationId'));
                        if (
                            $candidate &&
                            (string) $candidate->project_id === (string) $targetProjectId &&
                            (empty($cleanBloggerName) || Integration::bloggerNamesMatch($candidate->blogger_name, $cleanBloggerName))
                        ) {
                            $existingIntegration = $candidate;
                        }
                    }
                    if (!$existingIntegration) {
                        $cleanPlatform = mb_strtolower(trim($report->platform ?? ''), 'UTF-8');
                        $cleanTarget = Integration::cleanBloggerName($cleanBloggerName);
                        if ($cleanTarget !== '') {
                            $existingIntegration = Integration::where('project_id', $targetProjectId)
                                ->where(function ($q) use ($cleanPlatform) {
                                    if (!empty($cleanPlatform)) {
                                        $q->whereRaw('LOWER(platform) = ?', [$cleanPlatform]);
                                    }
                                })
                                ->where(function ($q) use ($cleanTarget) {
                                    $q->whereRaw('LOWER(blogger_name) = ?', [$cleanTarget])
                                        ->orWhereRaw('LOWER(blogger_name) = ?', ['@' . $cleanTarget])
                                        ->orWhereRaw("LOWER(REPLACE(REPLACE(blogger_name, '@', ''), '#', '')) = ?", [$cleanTarget]);
                                })
                                ->first();
                        }

                        if (!$existingIntegration && Integration::normalizeBloggerName($cleanBloggerName) !== '') {
                            $existingIntegration = Integration::where('project_id', $targetProjectId)
                                ->get()
                                ->first(function ($int) use ($cleanBloggerName, $cleanPlatform) {
                                    if (!Integration::bloggerNamesMatch($int->blogger_name, $cleanBloggerName)) {
                                        return false;
                                    }
                                    if (!empty($cleanPlatform) && !empty($int->platform) && mb_strtolower(trim($int->platform), 'UTF-8') !== $cleanPlatform) {
                                        return false;
                                    }
                                    return true;
                                });
                        }
                    }

                    $groupSlotsCount = $group['slots_count'];
                    $groupSlotsConfig = $group['slots_config'];

                    if ($paymentType === 'full') {
                        $groupPaidSlotsCount = $groupSlotsCount;
                    } else if ($paymentType === 'remaining') {
                        $groupPaidSlotsCount = ($groupSlotsCount > 0) ? $groupSlotsCount : $report->paid_slots_count;
                    } else {
                        $groupPaidSlotsCount = ($report->slots_count > 0)
                            ? (int) round(($groupSlotsCount / $report->slots_count) * $report->paid_slots_count)
                            : $report->paid_slots_count;
                    }

                    if ($existingIntegration) {
                        $hasPriorReports = Report::where('project_id', $targetProjectId)
                            ->where('platform', $report->platform)
                            ->where('id', '!=', $report->id)
                            ->get()
                            ->contains(fn ($r) => $r->channel_blogger && Integration::bloggerNamesMatch($r->channel_blogger, $cleanBloggerName));
                        $prePaymentStages = array_values(array_unique(array_merge(
                            ['wishlist', 'negotiation', 'requisites_pending', 'ready_for_payment'],
                            KanbanColumn::getPaymentReadyStageIds()
                        )));
                        $isPrePaymentStage = empty($existingIntegration->kanban_stage)
                            || in_array($existingIntegration->kanban_stage, $prePaymentStages, true);

                        if ($paymentType === 'remaining') {
                            $newPaidSlotsCount = min($existingIntegration->slots_count, $existingIntegration->paid_slots_count + $groupPaidSlotsCount);
                            $existingIntegrationUpdate = [
                                'paid_slots_count' => $newPaidSlotsCount,
                            ];
                            if (!empty($report->blogger_page_link)) {
                                $existingIntegrationUpdate['blogger_page_link'] = $report->blogger_page_link;
                            }
                        } else if ($isPrePaymentStage || !$hasPriorReports) {
                            // The deal was in a pre-payment stage or had no prior reports yet; this report fulfills it rather than doubling slots.
                            $existingIntegrationUpdate = [
                                'price_per_slot' => $report->price_per_slot,
                                'slots_count' => max($existingIntegration->slots_count, $groupSlotsCount),
                                'paid_slots_count' => max($existingIntegration->paid_slots_count, $groupPaidSlotsCount),
                                'slots_config' => !empty($groupSlotsConfig) ? $groupSlotsConfig : $existingIntegration->slots_config,
                                'kanban_stage' => 'paid_in_progress',
                                'status' => 'active',
                            ];
                            if (!empty($report->blogger_page_link)) {
                                $existingIntegrationUpdate['blogger_page_link'] = $report->blogger_page_link;
                            }
                        } else {
                            $newSlotsCount = $existingIntegration->slots_count + $groupSlotsCount;
                            $newPaidSlotsCount = $existingIntegration->paid_slots_count + $groupPaidSlotsCount;
                            $mergedSlotsConfig = array_merge($existingIntegration->slots_config ?? [], $groupSlotsConfig);

                            $existingIntegrationUpdate = [
                                'price_per_slot' => $report->price_per_slot,
                                'slots_count' => $newSlotsCount,
                                'paid_slots_count' => $newPaidSlotsCount,
                                'slots_config' => $mergedSlotsConfig,
                                'kanban_stage' => 'paid_in_progress',
                                'status' => 'active',
                            ];
                            if (!empty($report->blogger_page_link)) {
                                $existingIntegrationUpdate['blogger_page_link'] = $report->blogger_page_link;
                            }
                        }

                        if (empty($existingIntegration->kanban_stage) || in_array($existingIntegration->kanban_stage, $prePaymentStages, true)) {
                            $existingIntegrationUpdate['kanban_stage'] = 'paid_in_progress';
                        }
                        $existingIntegrationUpdate['status'] = 'active';

                        if (!empty($report->destination) && empty($existingIntegration->referral_link)) {
                            $existingIntegrationUpdate['referral_link'] = $report->destination;
                        }

                        $reportDate = \Carbon\Carbon::parse($report->date);
                        $targetEndDate = $reportDate->copy()->addDays(14);
                        if (!$existingIntegration->start_date || $reportDate->lt($existingIntegration->start_date)) {
                            $existingIntegrationUpdate['start_date'] = $reportDate;
                        }
                        if (!$existingIntegration->end_date || $targetEndDate->gt($existingIntegration->end_date)) {
                            $existingIntegrationUpdate['end_date'] = $targetEndDate;
                        }

                        if (empty($existingIntegration->created_by) && !empty($createdByName)) {
                            $existingIntegrationUpdate['created_by'] = $createdByName;
                        } elseif (
                            !empty(trim((string) $existingIntegration->created_by)) &&
                            ($isPrePaymentStage || $actorUser?->role === \App\Enums\UserRole::Financier)
                        ) {
                            $managerName = trim((string) $existingIntegration->created_by);
                            if ($report->created_by !== $managerName) {
                                $report->created_by = $managerName;
                                $report->saveQuietly();
                            }
                        }

                        if (blank($existingIntegration->blogger_cabinet_token)) {
                            $existingIntegrationUpdate['blogger_cabinet_token'] = Integration::generateCabinetToken($existingIntegration->blogger_name ?: $cleanBloggerName);
                        }

                        $existingIntegration->update($existingIntegrationUpdate);
                        $existingIntegration->syncWithReports();
                        $cabinetToken = $existingIntegration->blogger_cabinet_token ?: ($existingIntegrationUpdate['blogger_cabinet_token'] ?? null);
                    } else {
                        $token = Integration::generateCabinetToken($cleanBloggerName);
                        $referralLink = $report->destination;
                        $startDate = \Carbon\Carbon::parse($report->date);
                        $endDate = $startDate->copy()->addDays(14);

                        $newIntegration = Integration::create([
                            'project_id' => $targetProjectId,
                            'blogger_name' => $cleanBloggerName,
                            'blogger_page_link' => $report->blogger_page_link,
                            'start_date' => $startDate,
                            'platform' => $report->platform,
                            'referral_link' => $referralLink,
                            'price_per_slot' => $report->price_per_slot,
                            'slots_count' => $groupSlotsCount,
                            'paid_slots_count' => $groupPaidSlotsCount,
                            'end_date' => $endDate,
                            'status' => 'active',
                            'kanban_stage' => 'paid_in_progress',
                            'blogger_cabinet_token' => $token,
                            'slots_config' => $groupSlotsConfig,
                            'created_by' => $createdByName,
                        ]);
                        $newIntegration->syncWithReports();
                        $cabinetToken = $newIntegration->blogger_cabinet_token;
                    }
                }
            }

            // Reload to get calculated values
            $report->refresh();
            $report->load('project');

            // Robust resolution of cabinet token
            if ($paymentType !== 'other' && empty($cabinetToken)) {
                $cleanBloggerName = trim(str_replace(['@', '#'], '', $report->channel_blogger ?? ''));
                $targetProj = $report->project_id;
                if (!$targetProj && !empty($report->slots_config)) {
                    foreach ($report->slots_config as $slot) {
                        if (!empty($slot['projectId'])) {
                            $targetProj = $slot['projectId'];
                            break;
                        }
                    }
                }

                if ($request->filled('integrationId')) {
                    $int = Integration::find($request->input('integrationId'));
                    if (
                        $int &&
                        (!$targetProj || (string) $int->project_id === (string) $targetProj) &&
                        (empty($cleanBloggerName) || Integration::bloggerNamesMatch($int->blogger_name, $cleanBloggerName))
                    ) {
                        if (blank($int->blogger_cabinet_token)) {
                            $int->blogger_cabinet_token = Integration::generateCabinetToken($int->blogger_name ?: ($report->channel_blogger ?? 'blogger'));
                            $int->saveQuietly();
                        }
                        $cabinetToken = $int->blogger_cabinet_token;
                    }
                }

                if (empty($cabinetToken)) {
                    $query = Integration::query();
                    if ($targetProj) {
                        $query->where('project_id', $targetProj);
                    }
                    if ($report->platform) {
                        $query->where('platform', $report->platform);
                    }
                    $query->where(function ($q) use ($cleanBloggerName) {
                        $q->whereRaw('LOWER(blogger_name) = ?', [strtolower($cleanBloggerName)])
                            ->orWhereRaw('LOWER(blogger_name) = ?', ['@' . strtolower($cleanBloggerName)])
                            ->orWhereRaw("LOWER(REPLACE(REPLACE(blogger_name, '@', ''), '#', '')) = ?", [strtolower($cleanBloggerName)]);
                    });
                    $integration = $query->latest('id')->first();

                    if (!$integration && !$targetProj && $cleanBloggerName !== '') {
                        $integration = Integration::where(function ($q) use ($cleanBloggerName) {
                            $q->whereRaw('LOWER(blogger_name) = ?', [strtolower($cleanBloggerName)])
                                ->orWhereRaw('LOWER(blogger_name) = ?', ['@' . strtolower($cleanBloggerName)])
                                ->orWhereRaw("LOWER(REPLACE(REPLACE(blogger_name, '@', ''), '#', '')) = ?", [strtolower($cleanBloggerName)]);
                        })->latest('id')->first();
                    }

                    if ($integration) {
                        if (blank($integration->blogger_cabinet_token)) {
                            $integration->blogger_cabinet_token = Integration::generateCabinetToken($integration->blogger_name ?: $cleanBloggerName);
                            $integration->saveQuietly();
                        }
                        $cabinetToken = $integration->blogger_cabinet_token;
                    }
                }
            }

            // Send Telegram notification synchronously before returning 201 so delivery is immediate and telegram_message_url is populated before any delete/edit action
            $lang = $request->input('lang', 'uz');
            $receiptsForTg = $receipts;
            $createdByName = $report->created_by;

            try {
                $tgSuccess = \App\Services\TelegramService::sendReportNotification($report, $receiptsForTg, $lang, $createdByName);
                if ($tgSuccess) {
                    $report->update(['telegram_sent' => true]);
                }
            } catch (\Throwable $e) {
                \Illuminate\Support\Facades\Log::error("Failed to send Telegram report notification: " . $e->getMessage());
            }

            // Append to Google Sheets asynchronously after response to keep UI responsive
            dispatch(function () use ($report) {
                try {
                    $sheetsSuccess = \App\Services\GoogleSheetsService::appendReport($report);
                    if ($sheetsSuccess) {
                        $report->update(['sheets_sent' => true]);
                    }
                } catch (\Throwable $e) {
                    \Illuminate\Support\Facades\Log::error("Failed to append report to Google Sheets: " . $e->getMessage());
                }
            })->afterResponse();

            $report->refresh();
            $report->loadMissing('project');

            \App\Services\ActivityLogger::report('CREATED', "Создан финансовый отчет {$report->formatted_id} ({$report->channel_blogger}, сумма: {$report->paid_amount})", [
                'report_id' => $report->id,
                'formatted_id' => $report->formatted_id,
                'channel_blogger' => $report->channel_blogger,
                'platform' => $report->platform,
                'payment_type' => $report->payment_type,
                'paid_amount' => $report->paid_amount,
                'total_amount' => $report->total_amount,
            ]);

            $payload = $this->formatReport($report);
            $payload['bloggerCabinetToken'] = $cabinetToken;
            return response()->json($payload, 201);

        } catch (\Illuminate\Validation\ValidationException $e) {
            return response()->json([
                'message' => 'Validation failed',
                'errors' => $e->errors(),
            ], 422);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Report store error: ' . $e->getMessage() . ' | ' . $e->getFile() . ':' . $e->getLine());
            return response()->json([
                'message' => $e->getMessage(),
                'file' => basename($e->getFile()),
                'line' => $e->getLine(),
            ], 500);
        }
    }

    public function update(Request $request, Report $report)
    {
        try {
            $request->validate([
                'paymentType' => 'nullable|string|in:prepaid,full,other,remaining',
                'date' => 'sometimes|required|date',
                'projectId' => 'nullable|exists:projects,id',
                'destination' => 'nullable|string|max:255',
                'channelBlogger' => 'nullable|string|max:255',
                'bloggerPageLink' => 'nullable|string',
                'platform' => 'nullable|in:Telegram,Instagram,YouTube,MAX,TikTok',
                'slotsCount' => 'nullable|integer|min:0',
                'paidSlotsCount' => 'nullable|integer|min:0',
                'pricePerSlot' => 'nullable|numeric|min:0',
                'comments' => 'nullable|string',
                'slotsConfig' => 'nullable|array',
                'amount' => 'nullable|numeric|min:0',
                'receipt' => 'nullable|string',
                'receipts' => 'nullable|array',
            ]);

            $oldProject = $report->project_id;
            $oldPlatform = $report->platform;
            $oldBlogger = $report->channel_blogger;

            $updateData = [];
            if ($request->has('date'))
                $updateData['date'] = $request->date;
            if ($request->has('projectId'))
                $updateData['project_id'] = $request->projectId ?: null;
            if ($request->has('destination'))
                $updateData['destination'] = $request->destination ?: null;
            if ($request->has('comments'))
                $updateData['comments'] = $request->comments;
            if ($request->has('channelBlogger'))
                $updateData['channel_blogger'] = $request->channelBlogger;
            if ($request->has('bloggerPageLink'))
                $updateData['blogger_page_link'] = $request->bloggerPageLink;
            if ($request->has('platform'))
                $updateData['platform'] = $request->platform;
            if ($request->has('slotsCount'))
                $updateData['slots_count'] = $request->slotsCount;
            if ($request->has('paidSlotsCount'))
                $updateData['paid_slots_count'] = $request->paidSlotsCount;
            if ($request->has('pricePerSlot'))
                $updateData['price_per_slot'] = $request->pricePerSlot;
            if ($request->has('slotsConfig')) {
                $incomingSlots = is_array($request->slotsConfig) ? $request->slotsConfig : [];
                $existingSlots = is_array($report->slots_config) ? $report->slots_config : [];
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
            if ($request->has('paymentType'))
                $updateData['payment_type'] = $request->paymentType;

            if ($request->has('receipts') && is_array($request->input('receipts'))) {
                $cleanReceipts = array_values(array_filter(array_map(function ($r) {
                    if (empty($r) || !is_string($r)) {
                        return null;
                    }
                    if (MediaController::isMediaUrl($r)) {
                        $resolved = MediaController::resolveMediaUrlToDataUri($r);
                        if ($resolved !== null) {
                            return $resolved;
                        }
                    }
                    return $r;
                }, $request->input('receipts')), function ($r) {
                    if (empty($r) || !is_string($r))
                        return false;
                    if (str_starts_with($r, 'data:')) {
                        return str_starts_with(strtolower($r), 'data:image/');
                    }
                    return !preg_match('/\.pdf(\?.*)?$/i', $r);
                }));
                if (count($cleanReceipts) === 1) {
                    $updateData['receipt'] = $cleanReceipts[0];
                } elseif (count($cleanReceipts) > 1) {
                    $updateData['receipt'] = json_encode($cleanReceipts);
                } else {
                    $updateData['receipt'] = null;
                }
            } elseif ($request->has('receipt')) {
                $raw = $request->input('receipt');
                if (is_string($raw) && MediaController::isMediaUrl($raw)) {
                    $raw = MediaController::resolveMediaUrlToDataUri($raw) ?? $raw;
                }
                if (is_string($raw) && (str_starts_with(strtolower($raw), 'data:image/') || (!str_starts_with($raw, 'data:') && !preg_match('/\.pdf(\?.*)?$/i', $raw)))) {
                    $updateData['receipt'] = $raw;
                } else {
                    $updateData['receipt'] = null;
                }
            }

            if ($report->payment_type === 'other' || $request->input('paymentType') === 'other') {
                if ($request->has('amount')) {
                    $existingComm = max(0.0, (float) ($report->commission ?? 0));
                    $amt = round((float) $request->amount + $existingComm, 2);
                    $updateData['total_amount'] = $amt;
                    $updateData['paid_amount'] = $amt;
                    $updateData['price_per_slot'] = $amt;
                }
            } else {
                $slots = $request->input('slotsCount', $report->slots_count) ?? 1;
                $price = $request->input('pricePerSlot', $report->price_per_slot) ?? 0;
                $paidSlots = $request->input('paidSlotsCount', $report->paid_slots_count) ?? $slots;
                $existingComm = max(0.0, (float) ($report->commission ?? 0));

                if ($request->has('totalAmount') && $request->totalAmount !== null && $request->totalAmount !== '') {
                    $raw = (float) $request->totalAmount;
                    $updateData['total_amount'] = (abs($raw - round($raw)) < 0.05) ? round($raw) : round($raw, 2);
                } elseif ($request->has('pricePerSlot') || $request->has('slotsCount')) {
                    $raw = ($slots * $price) + $existingComm;
                    $updateData['total_amount'] = (abs($raw - round($raw)) < 0.05) ? round($raw) : round($raw, 2);
                }

                if ($request->has('paidAmount') && $request->paidAmount !== null && $request->paidAmount !== '') {
                    $raw = (float) $request->paidAmount;
                    $updateData['paid_amount'] = (abs($raw - round($raw)) < 0.05) ? round($raw) : round($raw, 2);
                } elseif ($request->has('paidSlotsCount') || $request->has('pricePerSlot')) {
                    $raw = ($paidSlots * $price) + $existingComm;
                    $updateData['paid_amount'] = (abs($raw - round($raw)) < 0.05) ? round($raw) : round($raw, 2);
                }
            }

            $report->update($updateData);
            $report->refresh();

            // Sync integration if applicable
            if ($report->payment_type !== 'other') {
                $targetProject = $report->project_id ?: $oldProject;
                $targetPlatform = $report->platform ?: $oldPlatform;
                $targetBlogger = $report->channel_blogger ?: $oldBlogger;
                if ($targetProject && $targetBlogger) {
                    $cleanTarget = Integration::cleanBloggerName($targetBlogger);
                    $platformsToCheck = array_values(array_unique(array_filter([$targetPlatform, $oldPlatform])));

                    $integration = null;
                    if ($cleanTarget !== '') {
                        $integration = Integration::where('project_id', $targetProject)
                            ->where(function ($q) use ($platformsToCheck) {
                                if (!empty($platformsToCheck)) {
                                    $q->whereIn('platform', $platformsToCheck);
                                }
                            })
                            ->where(function ($q) use ($cleanTarget) {
                                $q->whereRaw('LOWER(blogger_name) = ?', [$cleanTarget])
                                    ->orWhereRaw('LOWER(blogger_name) = ?', ['@' . $cleanTarget])
                                    ->orWhereRaw("LOWER(REPLACE(REPLACE(blogger_name, '@', ''), '#', '')) = ?", [$cleanTarget]);
                            })
                            ->first();
                    }

                    if (!$integration && Integration::normalizeBloggerName($targetBlogger) !== '') {
                        $integration = Integration::where('project_id', $targetProject)
                            ->get()
                            ->first(function ($int) use ($targetBlogger, $platformsToCheck) {
                                if (!Integration::bloggerNamesMatch($int->blogger_name, $targetBlogger)) {
                                    return false;
                                }
                                return empty($platformsToCheck) || in_array($int->platform, $platformsToCheck);
                            });

                        if (!$integration) {
                            // Fallback matching strictly by project & blogger name
                            $integration = Integration::where('project_id', $targetProject)
                                ->get()
                                ->first(fn ($int) => Integration::bloggerNamesMatch($int->blogger_name, $targetBlogger));
                        }
                    }

                    if ($integration) {
                        if (!empty($report->platform) && $integration->platform !== $report->platform) {
                            $integration->platform = $report->platform;
                            $integration->saveQuietly();
                        }
                        $integration->syncWithReports();
                    }
                }
            }

            // Sync Telegram message if URL exists
            $lang = $request->input('lang', 'uz');
            dispatch(function () use ($report, $lang) {
                try {
                    TelegramService::updateReportNotification($report, $lang);
                } catch (\Throwable $e) {
                    \Illuminate\Support\Facades\Log::warning("Failed to update Telegram report notification: " . $e->getMessage());
                }
            })->afterResponse();

            $report->loadMissing('project');

            \App\Services\ActivityLogger::report('UPDATED', "Обновлен финансовый отчет {$report->formatted_id} ({$report->channel_blogger}, сумма: {$report->paid_amount})", [
                'report_id' => $report->id,
                'formatted_id' => $report->formatted_id,
                'channel_blogger' => $report->channel_blogger,
                'paid_amount' => $report->paid_amount,
            ]);

            return response()->json($this->formatReport($report));
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::error('Report update error: ' . $e->getMessage());
            return response()->json(['message' => $e->getMessage()], 500);
        }
    }

    public function destroy(Report $report)
    {
        $reportId = $report->id;
        $projectId = $report->project_id;
        $platform = $report->platform;
        $channelBlogger = $report->channel_blogger;
        $paymentType = $report->payment_type;

        // Delete telegram notification if exists
        try {
            TelegramService::deleteReportNotification($report);
        } catch (\Throwable $e) {
            \Illuminate\Support\Facades\Log::warning("Failed to delete telegram message for report #{$report->id}: " . $e->getMessage());
        }

        $report->delete();

        \App\Services\ActivityLogger::report('DELETED', "Удален финансовый отчет #{$reportId} ({$channelBlogger})", [
            'report_id' => $reportId,
            'channel_blogger' => $channelBlogger,
            'project_id' => $projectId,
        ]);

        if ($paymentType !== 'other' && $projectId !== null && $channelBlogger !== null && $platform !== null) {
            $cleanBloggerName = Integration::cleanBloggerName($channelBlogger);

            $integration = null;
            if ($cleanBloggerName !== '') {
                $integration = Integration::where('project_id', $projectId)
                    ->where('platform', $platform)
                    ->where(function ($q) use ($cleanBloggerName) {
                        $q->whereRaw('LOWER(blogger_name) = ?', [$cleanBloggerName])
                            ->orWhereRaw('LOWER(blogger_name) = ?', ['@' . $cleanBloggerName])
                            ->orWhereRaw("LOWER(REPLACE(REPLACE(blogger_name, '@', ''), '#', '')) = ?", [$cleanBloggerName]);
                    })
                    ->first();
            }

            if (!$integration && Integration::normalizeBloggerName($channelBlogger) !== '') {
                $integration = Integration::where('project_id', $projectId)
                    ->where('platform', $platform)
                    ->get()
                    ->first(fn ($int) => Integration::bloggerNamesMatch($int->blogger_name, $channelBlogger));
            }

            if ($integration) {
                // Find remaining reports for this integration
                $remainingReports = Report::where('project_id', $projectId)
                    ->where('platform', $platform)
                    ->get()
                    ->filter(fn ($r) => $r->channel_blogger && Integration::bloggerNamesMatch($r->channel_blogger, $channelBlogger));

                if ($remainingReports->isEmpty()) {
                    // Keep the Kanban card, chat history, requisites, and cabinet token intact;
                    // revert payment state and return the card to the "Ready for Payment" column.
                    $integration->paid_amount = 0;
                    $integration->paid_slots_count = 0;
                    $integration->kanban_stage = KanbanColumn::getPrimaryPaymentStageId();
                    $integration->status = 'active';
                    $integration->saveQuietly();
                } else {
                    $integration->syncWithReports();
                }
            }
        }

        return response()->json(['success' => true], 200);
    }
}
