<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class OtherPaymentOrder extends Model
{
    use HasFactory;

    protected $fillable = [
        'project_id',
        'one_time_payment_id',
        'recipient',
        'card_or_requisites',
        'purpose',
        'amount',
        'commission',
        'desired_date',
        'priority',
        'comments',
        'receipt',
        'status',
        'created_by',
        'paid_by',
        'paid_at',
        'report_id',
    ];

    protected $casts = [
        'amount' => 'float',
        'commission' => 'float',
        'desired_date' => 'date:Y-m-d',
        'paid_at' => 'datetime',
    ];

    public function project(): BelongsTo
    {
        return $this->belongsTo(Project::class);
    }

    public function oneTimePayment(): BelongsTo
    {
        return $this->belongsTo(OneTimePayment::class);
    }

    public function report(): BelongsTo
    {
        return $this->belongsTo(Report::class);
    }
}
