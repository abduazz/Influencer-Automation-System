<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Support\Carbon;

/**
 * App\Models\Report
 *
 * @property int $id
 * @property Carbon|null $date
 * @property int|null $project_id
 * @property string|null $destination
 * @property string|null $channel_blogger
 * @property string|null $blogger_page_link
 * @property string|null $platform
 * @property int|null $slots_count
 * @property int|null $paid_slots_count
 * @property float|null $price_per_slot
 * @property float|null $paid_amount
 * @property float|null $commission
 * @property float|null $total_amount
 * @property string|null $comments
 * @property array|null $slots_config
 * @property string|null $payment_type
 * @property string|null $receipt
 * @property string|null $telegram_message_url
 * @property bool $telegram_sent
 * @property bool $sheets_sent
 * @property string|null $created_by
 * @property Carbon|null $created_at
 * @property Carbon|null $updated_at
 * @property-read Project|null $project
 * @property-read array $receipts
 */
class Report extends Model
{
    use HasFactory;

    protected $fillable = [
        'payment_type',
        'date',
        'project_id',
        'destination',
        'channel_blogger',
        'blogger_page_link',
        'platform',
        'slots_count',
        'paid_slots_count',
        'price_per_slot',
        'paid_amount',
        'commission',
        'total_amount',
        'comments',
        'slots_config',
        'receipt',
        'telegram_message_url',
        'telegram_duplicate_message_url',
        'telegram_sent',
        'sheets_sent',
        'created_by',
    ];

    protected $casts = [
        'date' => 'date',
        'price_per_slot' => 'decimal:2',
        'paid_amount' => 'decimal:2',
        'commission' => 'decimal:2',
        'total_amount' => 'decimal:2',
        'slots_count' => 'integer',
        'paid_slots_count' => 'integer',
        'slots_config' => 'array',
        'telegram_sent' => 'boolean',
        'sheets_sent' => 'boolean',
    ];

    protected static function booted(): void
    {
        static::saving(function (Report $report): void {
            if ($report->payment_type === 'remaining') {
                $rawTotal = ((float) $report->total_amount > 0) ? (float) $report->total_amount : ((float) $report->price_per_slot * (int) $report->paid_slots_count);
                $rawPaid = ((float) $report->paid_amount > 0) ? (float) $report->paid_amount : ((float) $report->price_per_slot * (int) $report->paid_slots_count);
                $report->total_amount = (abs($rawTotal - round($rawTotal)) < 0.15) ? round($rawTotal) : round($rawTotal, 2);
                $report->paid_amount = (abs($rawPaid - round($rawPaid)) < 0.15) ? round($rawPaid) : round($rawPaid, 2);
            } else if ($report->payment_type !== 'other') {
                $rawTotal = ((float) $report->total_amount > 0) ? (float) $report->total_amount : ((float) $report->price_per_slot * (int) $report->slots_count);
                $rawPaid = ((float) $report->paid_amount > 0) ? (float) $report->paid_amount : ((float) $report->price_per_slot * (int) $report->paid_slots_count);
                if ($report->payment_type === 'full' && $rawPaid <= 0 && $rawTotal > 0) {
                    $rawPaid = $rawTotal;
                }
                $report->total_amount = (abs($rawTotal - round($rawTotal)) < 0.15) ? round($rawTotal) : round($rawTotal, 2);
                $report->paid_amount = (abs($rawPaid - round($rawPaid)) < 0.15) ? round($rawPaid) : round($rawPaid, 2);
            }
        });
    }

    protected $appends = [
        'receipts',
        'formatted_id',
    ];

    public function getFormattedIdAttribute(): string
    {
        $prefix = !empty($this->project?->prefix) ? strtoupper(trim((string) $this->project->prefix)) : null;
        if ($prefix) {
            return "#{$prefix}-{$this->id}";
        }
        return "#{$this->id}";
    }

    public function getReceiptsAttribute(): array
    {
        if (empty($this->receipt)) {
            return [];
        }

        $trimmed = trim($this->receipt);
        if (str_starts_with($trimmed, '[') && str_ends_with($trimmed, ']')) {
            $decoded = json_decode($trimmed, true);
            if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
                return array_values(array_filter($decoded, fn($item) => !empty($item) && is_string($item)));
            }
        }

        return [$this->receipt];
    }

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }
}
