<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;

class OneTimePayment extends Model
{
    use HasFactory;

    protected $fillable = [
        'recipient',
        'card_or_requisites',
        'purpose',
        'status',
        'created_by',
        'submitted_at',
    ];

    protected $casts = [
        'submitted_at' => 'datetime',
    ];

    public function orders(): HasMany
    {
        return $this->hasMany(OtherPaymentOrder::class);
    }
}
