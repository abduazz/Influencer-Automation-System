<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;

class KanbanColumn extends Model
{
    use HasFactory;

    protected $fillable = [
        'column_id',
        'title',
        'color',
        'position',
        'is_hidden',
    ];

    protected $casts = [
        'position' => 'integer',
        'is_hidden' => 'boolean',
    ];

    /**
     * Resolve Kanban column_id values that represent the payment-ready queue ("Rekvizitlari olindi" / ready_for_payment).
     *
     * @return string[]
     */
    public static function getPaymentReadyStageIds(): array
    {
        try {
            $columns = static::all(['column_id', 'title']);
        } catch (\Throwable $e) {
            return ['ready_for_payment'];
        }

        if ($columns->isEmpty()) {
            return ['ready_for_payment'];
        }

        $rekvizitlariOlindiIds = $columns
            ->filter(fn ($col) => preg_match('/rekvizitlari\s*olindi/iu', (string) ($col->title ?? '')))
            ->pluck('column_id')
            ->filter(fn ($id) => is_string($id) && trim($id) !== '')
            ->values()
            ->all();

        if (!empty($rekvizitlariOlindiIds)) {
            return array_values(array_unique($rekvizitlariOlindiIds));
        }

        $excluded = ['backlog', 'wishlist', 'negotiation', 'requisites_pending', 'paid_in_progress', 'completed'];
        $matchedIds = $columns
            ->filter(function ($col) use ($excluded) {
                $colId = (string) ($col->column_id ?? '');
                if ($colId === '' || in_array($colId, $excluded, true)) {
                    return false;
                }
                if ($colId === 'ready_for_payment') {
                    return true;
                }
                return (bool) preg_match(
                    '/получен.*реквизит|готов.*оплат|к\s*оплат|ожидает\s*оплат|выплат|to.?lov.*tayyor/iu',
                    (string) ($col->title ?? '')
                );
            })
            ->pluck('column_id')
            ->values()
            ->all();

        return !empty($matchedIds)
            ? array_values(array_unique($matchedIds))
            : ['ready_for_payment'];
    }

    public static function getPrimaryPaymentStageId(): string
    {
        $ids = static::getPaymentReadyStageIds();
        return $ids[0] ?? 'ready_for_payment';
    }

    public static function isPaymentReadyStage(?string $stage): bool
    {
        $clean = mb_strtolower(trim((string) $stage), 'UTF-8');
        if ($clean === '') {
            return false;
        }
        foreach (static::getPaymentReadyStageIds() as $id) {
            if (mb_strtolower(trim((string) $id), 'UTF-8') === $clean) {
                return true;
            }
        }
        return false;
    }
}
