<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * App\Models\Integration
 *
 * @property int $id
 * @property int|null $project_id
 * @property string $blogger_name
 * @property string|null $blogger_page_link
 * @property string|null $telegram_username
 * @property string|null $telegram_chat_id
 * @property Carbon|null $start_date
 * @property Carbon|null $end_date
 * @property string|null $platform
 * @property string|null $referral_link
 * @property float|null $price_per_slot
 * @property int $slots_count
 * @property int $paid_slots_count
 * @property float|null $paid_amount
 * @property float|null $total_amount
 * @property string $currency
 * @property string $status
 * @property string|null $blogger_cabinet_token
 * @property array|null $slots_config
 * @property string|null $comments
 * @property string|null $kanban_stage
 * @property string|null $created_by
 * @property int|null $subscribers_count
 * @property Carbon|null $subscribers_updated_at
 * @property array|null $subscribers_history
 * @property string|null $requisites
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read Project|null $project
 */
class Integration extends Model
{
    use HasFactory;

    protected $fillable = [
        'project_id',
        'blogger_name',
        'blogger_page_link',
        'telegram_username',
        'telegram_chat_id',
        'start_date',
        'platform',
        'referral_link',
        'price_per_slot',
        'slots_count',
        'paid_slots_count',
        'paid_amount',
        'total_amount',
        'currency',
        'end_date',
        'status',
        'blogger_cabinet_token',
        'slots_config',
        'comments',
        'kanban_stage',
        'created_by',
        'subscribers_count',
        'subscribers_updated_at',
        'subscribers_history',
        'requisites',
    ];

    protected $casts = [
        'start_date' => 'date',
        'end_date' => 'date',
        'price_per_slot' => 'decimal:2',
        'paid_amount' => 'decimal:2',
        'total_amount' => 'decimal:2',
        'slots_count' => 'integer',
        'paid_slots_count' => 'integer',
        'slots_config' => 'array',
        'comments' => 'array',
        'subscribers_count' => 'integer',
        'subscribers_updated_at' => 'datetime',
        'subscribers_history' => 'array',
        'requisites' => 'array',
    ];

    public static function generateCabinetToken(string $bloggerName): string
    {
        $slug = Str::slug(str_replace(['@', '#'], '', $bloggerName));
        do {
            $suffix = Str::lower(Str::random(6));
            $token = $slug ? ($slug . '-' . $suffix) : $suffix;
        } while (self::where('blogger_cabinet_token', $token)->exists());

        return $token;
    }

    /**
     * Resolve an integration by cabinet token first, falling back to numeric ID
     * only when the identifier consists strictly of digits (preventing MySQL
     * string-to-int coercion like '24news-abc' -> 24).
     */
    public static function resolveByTokenOrId(mixed $rawIdentifier): ?self
    {
        $identifier = trim((string) ($rawIdentifier ?? ''), " \t\n\r\0\x0B/");
        if ($identifier === '') {
            return null;
        }

        $byToken = static::where('blogger_cabinet_token', $identifier)->first();
        if ($byToken) {
            return $byToken;
        }

        if (ctype_digit($identifier)) {
            $numericId = (int) $identifier;
            if ($numericId > 0) {
                return static::find($numericId);
            }
        }

        return null;
    }

    public static function cleanBloggerName(?string $name): string
    {
        return mb_strtolower(trim(str_replace(['@', '#'], '', (string) $name)), 'UTF-8');
    }

    public static function normalizeBloggerName(?string $name): string
    {
        $lower = mb_strtolower(trim((string) $name), 'UTF-8');
        return (string) preg_replace('/[@#\s_\-\.]+/u', '', $lower);
    }

    public static function bloggerNamesMatch(?string $a, ?string $b): bool
    {
        $cleanA = static::cleanBloggerName($a);
        $cleanB = static::cleanBloggerName($b);
        if ($cleanA !== '' && $cleanA === $cleanB) {
            return true;
        }

        $normA = static::normalizeBloggerName($a);
        $normB = static::normalizeBloggerName($b);
        return $normA !== '' && $normA === $normB;
    }

    public function syncWithReports(bool $preserveStage = false): bool
    {
        if (!$this->exists || !$this->project_id || empty($this->blogger_name)) {
            return false;
        }

        $cleanPlatform = mb_strtolower(trim($this->platform ?? ''), 'UTF-8');

        $reports = Report::where('project_id', $this->project_id)
            ->where(function ($q) use ($cleanPlatform) {
                if (!empty($cleanPlatform)) {
                    $q->whereRaw('LOWER(platform) = ?', [$cleanPlatform])
                        ->orWhereNull('platform')
                        ->orWhere('platform', '');
                }
            })
            ->get()
            ->filter(fn ($r) => static::bloggerNamesMatch($r->channel_blogger, $this->blogger_name));

        // Fallback: match any reports for this blogger and project if platform was updated in report
        if ($reports->isEmpty()) {
            $reports = Report::where('project_id', $this->project_id)
                ->get()
                ->filter(fn ($r) => static::bloggerNamesMatch($r->channel_blogger, $this->blogger_name));
        }

        if ($reports->isEmpty()) {
            return false;
        }

        $totalPaidAmount = 0.0;
        $totalPaidSlots = 0;
        $totalReportSlots = 0;
        $mergedSlotsConfig = [];
        $latestPricePerSlot = (float) $this->price_per_slot;
        $latestBloggerPageLink = $this->blogger_page_link;
        $latestReferralLink = $this->referral_link;
        $minDate = null;
        $maxDate = null;

        $sortedReports = $reports->sortBy(function ($r) {
            return ($r->date ? $r->date->format('Y-m-d') : '') . '_' . str_pad($r->id, 10, '0', STR_PAD_LEFT);
        });

        foreach ($sortedReports as $rep) {
            $repDate = $rep->date ? \Carbon\Carbon::parse($rep->date) : null;
            if ($repDate) {
                if ($minDate === null || $repDate->lt($minDate)) {
                    $minDate = $repDate->copy();
                }
                if ($maxDate === null || $repDate->gt($maxDate)) {
                    $maxDate = $repDate->copy();
                }
            }

            if (!empty($rep->blogger_page_link)) {
                $latestBloggerPageLink = $rep->blogger_page_link;
            }
            if (!empty($rep->destination)) {
                $latestReferralLink = $rep->destination;
            }
            if ($rep->price_per_slot !== null && (float) $rep->price_per_slot > 0) {
                $latestPricePerSlot = (float) $rep->price_per_slot;
            }

            $repPaid = (float) ($rep->paid_amount ?? 0);
            $repTotal = (float) ($rep->total_amount ?? 0);
            $repPrice = (float) ($rep->price_per_slot ?? 0);
            $repCommission = max(0.0, (float) ($rep->commission ?? 0));
            $repPaidSlots = (int) ($rep->paid_slots_count ?? 0);

            if ($rep->payment_type === 'full' || ($repPaidSlots > 0 && $rep->slots_count > 0 && $repPaidSlots >= (int) $rep->slots_count)) {
                $repPaid = $repPaid > 0 ? $repPaid : $repTotal;
            } elseif ($repPaid <= 0 && $repPrice > 0 && $repPaidSlots > 0) {
                $repPaid = $repPrice * $repPaidSlots;
            } elseif ($repPaid <= 0 && $repTotal > 0) {
                $repPaid = $repTotal;
            }

            // Exclude bank commission from blogger payout so commission never inflates blogger price_per_slot
            $repNetPaid = max(0.0, $repPaid - $repCommission);
            $totalPaidAmount += $repNetPaid;

            $totalPaidSlots += $repPaidSlots;

            if ($rep->payment_type !== 'remaining') {
                $totalReportSlots += (int) ($rep->slots_count ?? 0);
            }

            if (!empty($rep->slots_config) && is_array($rep->slots_config)) {
                foreach ($rep->slots_config as $sIdx => $sItem) {
                    if (!is_array($sItem)) {
                        continue;
                    }
                    $slotPos = isset($sItem['slot']) && (int) $sItem['slot'] > 0
                        ? ((int) $sItem['slot'] - 1)
                        : $sIdx;
                    $mergedSlotsConfig[$slotPos] = array_merge($mergedSlotsConfig[$slotPos] ?? [], $sItem);
                }
            }
        }

        if ($totalReportSlots > 0) {
            $slotsCount = max($totalReportSlots, $totalPaidSlots);
        } else {
            $slotsCount = max(
                $totalPaidSlots,
                count($mergedSlotsConfig),
                (int) ($this->slots_count ?? 1),
                1
            );
        }

        // Re-index slotsConfig to ensure consistent 1..N indices while preserving timeline schedule metadata
        $finalSlotsConfig = [];
        for ($i = 1; $i <= $slotsCount; $i++) {
            $ownSlot = null;
            if (is_array($this->slots_config)) {
                foreach ($this->slots_config as $s) {
                    if (is_array($s) && isset($s['slot']) && (int) $s['slot'] === $i) {
                        $ownSlot = $s;
                        break;
                    }
                }
                if (!$ownSlot && isset($this->slots_config[$i - 1]) && is_array($this->slots_config[$i - 1])) {
                    $ownSlot = $this->slots_config[$i - 1];
                }
            }

            $repSlot = isset($mergedSlotsConfig[$i - 1]) && is_array($mergedSlotsConfig[$i - 1])
                ? $mergedSlotsConfig[$i - 1]
                : [];

            $allocatedAt = (!empty($repSlot['allocatedAt']))
                ? $repSlot['allocatedAt']
                : ((!empty($ownSlot['allocatedAt']))
                    ? $ownSlot['allocatedAt']
                    : ($minDate ? $minDate->format('Y-m-d') : now()->format('Y-m-d')));

            // Slots configuration: prioritized from the latest report, falling back to existing integration slot
            $slotPlatform = $repSlot['platform'] ?? $ownSlot['platform'] ?? $this->platform ?? 'Instagram';
            $defaultSlotFormat = match ($slotPlatform) {
                'Instagram' => 'Stories',
                'Telegram' => 'Post',
                'YouTube' => 'Shorts',
                'TikTok' => 'VideoPost',
                default => 'Post',
            };
            $slotItem = [
                'slot' => $i,
                'platform' => $slotPlatform,
                'format' => $repSlot['format'] ?? $ownSlot['format'] ?? $defaultSlotFormat,
                'projectId' => $repSlot['projectId'] ?? $ownSlot['projectId'] ?? (string) $this->project_id,
                'allocatedAt' => $allocatedAt,
            ];

            // Preserve execution & schedule metadata from own slot or report
            foreach (['scheduledDate', 'scheduledTime', 'prManager', 'topic', 'publishedAt', 'publishedUrl', 'isPublished', 'notes'] as $metaKey) {
                $val = $repSlot[$metaKey] ?? $ownSlot[$metaKey] ?? null;
                if ($val !== null && $val !== '') {
                    $slotItem[$metaKey] = $val;
                }
            }

            $finalSlotsConfig[] = $slotItem;
        }

        $unpaidSlots = max(0, $slotsCount - $totalPaidSlots);
        $totalAmount = $totalPaidAmount + ($unpaidSlots * $latestPricePerSlot);
        $effectivePricePerSlot = $slotsCount > 0 ? ($totalAmount / $slotsCount) : $latestPricePerSlot;

        $this->slots_count = $slotsCount;
        $this->paid_slots_count = $totalPaidSlots;
        $this->paid_amount = (abs($totalPaidAmount - round($totalPaidAmount)) < 0.15) ? round($totalPaidAmount) : round($totalPaidAmount, 2);
        $this->total_amount = (abs($totalAmount - round($totalAmount)) < 0.15) ? round($totalAmount) : round($totalAmount, 2);
        $this->price_per_slot = round($effectivePricePerSlot, 2);
        $this->slots_config = $finalSlotsConfig;
        if (!empty($latestBloggerPageLink)) {
            $this->blogger_page_link = $latestBloggerPageLink;
        }
        if (!empty($latestReferralLink)) {
            $this->referral_link = $latestReferralLink;
        }
        if ($minDate) {
            $this->start_date = $minDate;
        }
        if ($maxDate) {
            $this->end_date = $maxDate->copy()->addDays(14);
        }
        $publishedSlotsCount = 0;
        $sub = $this->submissions()->first();
        if ($sub && is_array($sub->data)) {
            foreach ($sub->data as $k => $v) {
                if (preg_match('/^slot_\d+$/', $k) && is_string($v) && trim($v) !== '') {
                    $publishedSlotsCount++;
                }
            }
        }

        if (!$preserveStage) {
            $allDone = ($slotsCount > 0 && $publishedSlotsCount >= $slotsCount);
            $prePaymentStages = array_values(array_unique(array_merge(
                ['wishlist', 'negotiation', 'requisites_pending', 'ready_for_payment'],
                KanbanColumn::getPaymentReadyStageIds()
            )));
            if (!$allDone && ($this->kanban_stage === 'completed' || $this->status === 'completed')) {
                $this->kanban_stage = 'paid_in_progress';
                $this->status = 'active';
            } elseif (empty($this->kanban_stage) || in_array($this->kanban_stage, $prePaymentStages, true)) {
                $this->kanban_stage = 'paid_in_progress';
            }
        }

        return $this->saveQuietly();
    }

    protected static function booted(): void
    {
        static::saving(function (Integration $integration): void {
            $hasReports = false;
            if ($integration->exists && $integration->project_id && static::cleanBloggerName($integration->blogger_name) !== '') {
                $hasReports = Report::where('project_id', $integration->project_id)
                    ->where('platform', $integration->platform)
                    ->get()
                    ->contains(fn ($r) => $r->channel_blogger && static::bloggerNamesMatch($r->channel_blogger, $integration->blogger_name));
            }

            if (!$hasReports) {
                if ($integration->total_amount === null || $integration->total_amount === '' || (($integration->isDirty('price_per_slot') || $integration->isDirty('slots_count')) && !$integration->isDirty('total_amount'))) {
                    $raw = (float) ($integration->price_per_slot ?? 0) * (int) ($integration->slots_count ?? 1);
                    $integration->total_amount = (abs($raw - round($raw)) < 0.15) ? round($raw) : round($raw, 2);
                }
                if ($integration->paid_amount === null || $integration->paid_amount === '' || (!$integration->isDirty('paid_amount') && ($integration->isDirty('price_per_slot') || $integration->isDirty('paid_slots_count')))) {
                    $paidSlots = $integration->paid_slots_count ?? $integration->slots_count ?? 1;
                    $rawPaid = (float) ($integration->price_per_slot ?? 0) * (int) $paidSlots;
                    $integration->paid_amount = (abs($rawPaid - round($rawPaid)) < 0.15) ? round($rawPaid) : round($rawPaid, 2);
                }
            } else {
                if ($integration->total_amount !== null && abs($integration->total_amount - round($integration->total_amount)) < 0.15) {
                    $integration->total_amount = round($integration->total_amount);
                }
                if ($integration->paid_amount !== null && abs($integration->paid_amount - round($integration->paid_amount)) < 0.15) {
                    $integration->paid_amount = round($integration->paid_amount);
                }
            }

            if (empty($integration->end_date)) {
                $start = $integration->start_date ? \Illuminate\Support\Carbon::parse($integration->start_date) : now();
                $integration->end_date = $start->copy()->addDays(14)->format('Y-m-d');
            }

            if (blank($integration->blogger_cabinet_token)) {
                $integration->blogger_cabinet_token = self::generateCabinetToken($integration->blogger_name ?? 'blogger');
            }
        });
    }

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    public function submissions(): HasMany
    {
        return $this->hasMany(BloggerSubmission::class);
    }

    public function bloggerRequisite(): \Illuminate\Database\Eloquent\Relations\HasOne
    {
        return $this->hasOne(BloggerRequisite::class);
    }

    public function chatMessages(): HasMany
    {
        return $this->hasMany(ChatMessage::class)->orderBy('created_at', 'asc');
    }
}
