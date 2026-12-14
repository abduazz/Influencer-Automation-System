<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\OneTimePayment;
use App\Services\ActivityLogger;
use App\Services\AuthService;
use App\Services\TelegramService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

class OneTimePaymentController extends Controller
{
    public function getItemsArray(): array
    {
        if (!Schema::hasTable('one_time_payments')) {
            return [];
        }

        return OneTimePayment::orderByDesc('submitted_at')
            ->orderByDesc('id')
            ->get()
            ->map(fn (OneTimePayment $item) => $this->formatItem($item))
            ->values()
            ->all();
    }

    public function index()
    {
        return response()->json($this->getItemsArray());
    }

    public function store(Request $request)
    {
        $validated = $request->validate([
            'recipient' => 'required|string|max:255',
            'cardOrRequisites' => 'required|string|max:2000',
            'purpose' => 'required|string|max:2000',
            'lang' => 'nullable|string|in:ru,uz,en',
        ], [
            'recipient.required' => 'Укажите получателя платежа.',
            'cardOrRequisites.required' => 'Укажите номер карты или реквизиты.',
            'purpose.required' => 'Укажите цель платежа.',
        ]);

        $authUser = app(AuthService::class)->resolveUserFromRequest($request);
        $createdBy = $authUser ? ($authUser->name ?: $authUser->email) : null;

        $payment = OneTimePayment::create([
            'recipient' => trim($validated['recipient']),
            'card_or_requisites' => trim($validated['cardOrRequisites']),
            'purpose' => trim($validated['purpose']),
            'status' => 'new',
            'created_by' => $createdBy,
            'submitted_at' => now(),
        ]);

        try {
            TelegramService::sendOneTimePaymentNotification($payment, $validated['lang'] ?? 'ru');
        } catch (\Throwable $e) {
            Log::warning('Failed to send one-time payment Telegram notification: ' . $e->getMessage());
        }

        ActivityLogger::requisites('ONE_TIME_PAYMENT_CREATED', "Создан одноразовый платёж #OTP-{$payment->id} ({$payment->recipient})", [
            'one_time_payment_id' => $payment->id,
            'recipient' => $payment->recipient,
        ]);

        return response()->json([
            'success' => true,
            'payment' => $this->formatItem($payment),
        ], 201);
    }

    public function updateStatus(Request $request, OneTimePayment $oneTimePayment)
    {
        $validated = $request->validate([
            'status' => 'required|string|in:new,ordered,paid,archived',
        ]);

        $oneTimePayment->update([
            'status' => $validated['status'],
        ]);

        return response()->json($this->formatItem($oneTimePayment));
    }

    public function destroy(OneTimePayment $oneTimePayment)
    {
        $id = $oneTimePayment->id;
        $recipient = $oneTimePayment->recipient;
        $oneTimePayment->delete();

        ActivityLogger::requisites('ONE_TIME_PAYMENT_DELETED', "Удалён одноразовый платёж #OTP-{$id} ({$recipient})", [
            'one_time_payment_id' => $id,
        ]);

        return response()->json(['success' => true]);
    }

    public function formatItem(OneTimePayment $item): array
    {
        return [
            'id' => (string) $item->id,
            'formattedId' => '#OTP-' . $item->id,
            'recipient' => $item->recipient,
            'cardOrRequisites' => $item->card_or_requisites,
            'purpose' => $item->purpose,
            'status' => $item->status ?? 'new',
            'createdBy' => $item->created_by,
            'submittedAt' => ($item->submitted_at ?? $item->created_at)?->toISOString() ?? now()->toISOString(),
        ];
    }
}
