<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Models\BloggerRequisite;
use App\Models\BloggerSubmission;
use App\Models\Integration;
use App\Models\OtherPaymentOrder;
use App\Models\Report;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\URL;

class MediaController extends Controller
{
    public const DATA_URI_PLACEHOLDER = '__DATA_URI__';

    public static function isDataUri(?string $value): bool
    {
        return is_string($value) && preg_match('/^\s*data:[^;]+;base64,/i', $value) === 1;
    }

    public static function isMediaUrl(?string $value): bool
    {
        return is_string($value) && str_contains($value, '/api/media/');
    }

    public static function signedUrl(string $routeName, array $params = []): string
    {
        return URL::temporarySignedRoute($routeName, now()->addHours(24), $params, false);
    }

    /**
     * Resolve an internal /api/media/... URL back to its stored data URI (for re-saves or Telegram delivery).
     */
    public static function resolveMediaUrlToDataUri(?string $url): ?string
    {
        if (!is_string($url) || !self::isMediaUrl($url)) {
            return null;
        }

        $path = parse_url($url, PHP_URL_PATH) ?: '';

        if (preg_match('#^/api/media/integrations/(\d+)/pending-receipt$#', $path, $m)) {
            $val = Cache::get("tg_int_receipt:{$m[1]}");
            return is_string($val) ? $val : null;
        }

        if (preg_match('#^/api/media/reports/(\d+)/slots/(\d+)$#', $path, $m)) {
            $report = Report::find((int) $m[1]);
            if (!$report || !is_array($report->slots_config)) {
                return null;
            }
            $slotNum = (int) $m[2];
            foreach ($report->slots_config as $item) {
                if (is_array($item) && isset($item['slot']) && (int) $item['slot'] === $slotNum) {
                    return isset($item['publishedUrl']) && is_string($item['publishedUrl']) ? $item['publishedUrl'] : null;
                }
            }
            $fallback = $report->slots_config[$slotNum - 1] ?? null;
            return is_array($fallback) && isset($fallback['publishedUrl']) && is_string($fallback['publishedUrl'])
                ? $fallback['publishedUrl']
                : null;
        }

        if (preg_match('#^/api/media/reports/(\d+)/(\d+)$#', $path, $m)) {
            $report = Report::find((int) $m[1]);
            $receipts = $report ? $report->receipts : [];
            $item = $receipts[(int) $m[2]] ?? null;
            return is_string($item) ? $item : null;
        }

        if (preg_match('#^/api/media/other-payment-orders/(\d+)/receipt$#', $path, $m)) {
            $order = OtherPaymentOrder::find((int) $m[1]);
            return $order && is_string($order->receipt) ? $order->receipt : null;
        }

        if (preg_match('#^/api/media/submissions/(\d+)/(slot_\d+)$#', $path, $m)) {
            $sub = BloggerSubmission::find((int) $m[1]);
            $val = is_array($sub?->data) ? ($sub->data[$m[2]] ?? null) : null;
            return is_string($val) ? $val : null;
        }

        if (preg_match('#^/api/media/integrations/(\d+)/slots/(\d+)$#', $path, $m)) {
            $integration = Integration::find((int) $m[1]);
            if (!$integration || !is_array($integration->slots_config)) {
                return null;
            }
            $slotNum = (int) $m[2];
            foreach ($integration->slots_config as $item) {
                if (is_array($item) && isset($item['slot']) && (int) $item['slot'] === $slotNum) {
                    return isset($item['publishedUrl']) && is_string($item['publishedUrl']) ? $item['publishedUrl'] : null;
                }
            }
            $fallback = $integration->slots_config[$slotNum - 1] ?? null;
            return is_array($fallback) && isset($fallback['publishedUrl']) && is_string($fallback['publishedUrl'])
                ? $fallback['publishedUrl']
                : null;
        }

        if (preg_match('#^/api/media/integrations/(\d+)/requisites/(front|back)$#', $path, $m)) {
            $integration = Integration::find((int) $m[1]);
            $key = $m[2] === 'front' ? 'passportFrontScan' : 'passportBackScan';
            $val = is_array($integration?->requisites) ? ($integration->requisites[$key] ?? null) : null;
            return is_string($val) ? $val : null;
        }

        if (preg_match('#^/api/media/requisites/(\d+)/(front|back)$#', $path, $m)) {
            $req = BloggerRequisite::find((int) $m[1]);
            if (!$req) {
                return null;
            }
            $val = $m[2] === 'front' ? $req->passport_front_scan : $req->passport_back_scan;
            return is_string($val) ? $val : null;
        }

        return null;
    }

    public function reportReceipt(Request $request, Report $report, int $index = 0)
    {
        $receipts = $report->receipts;
        $item = $receipts[$index] ?? null;

        return $this->serveDataUri($item);
    }

    public function reportSlot(Request $request, Report $report, int $slot)
    {
        $rawConfig = is_array($report->slots_config) ? $report->slots_config : [];
        $found = null;

        foreach ($rawConfig as $item) {
            if (is_array($item) && isset($item['slot']) && (int) $item['slot'] === $slot) {
                $found = $item;
                break;
            }
        }
        if (!$found && isset($rawConfig[$slot - 1]) && is_array($rawConfig[$slot - 1])) {
            $found = $rawConfig[$slot - 1];
        }

        return $this->serveDataUri($found['publishedUrl'] ?? null);
    }

    public function submissionSlot(Request $request, BloggerSubmission $submission, string $slot)
    {
        if (!preg_match('/^slot_\d+$/', $slot)) {
            abort(404);
        }

        $data = is_array($submission->data) ? $submission->data : [];
        return $this->serveDataUri($data[$slot] ?? null);
    }

    public function requisiteScan(Request $request, BloggerRequisite $requisite, string $side)
    {
        if (!in_array($side, ['front', 'back'], true)) {
            abort(404);
        }

        $value = $side === 'front' ? $requisite->passport_front_scan : $requisite->passport_back_scan;
        return $this->serveDataUri($value);
    }

    public function integrationRequisiteScan(Request $request, Integration $integration, string $side)
    {
        if (!in_array($side, ['front', 'back'], true)) {
            abort(404);
        }

        $reqs = is_array($integration->requisites) ? $integration->requisites : [];
        $key = $side === 'front' ? 'passportFrontScan' : 'passportBackScan';
        return $this->serveDataUri($reqs[$key] ?? null);
    }

    public function integrationSlot(Request $request, Integration $integration, int $slot)
    {
        $rawConfig = is_array($integration->slots_config) ? $integration->slots_config : [];
        $found = null;

        foreach ($rawConfig as $item) {
            if (is_array($item) && isset($item['slot']) && (int) $item['slot'] === $slot) {
                $found = $item;
                break;
            }
        }
        if (!$found && isset($rawConfig[$slot - 1]) && is_array($rawConfig[$slot - 1])) {
            $found = $rawConfig[$slot - 1];
        }

        return $this->serveDataUri($found['publishedUrl'] ?? null);
    }

    public function integrationPendingReceipt(Request $request, Integration $integration)
    {
        $cached = Cache::get("tg_int_receipt:{$integration->id}");
        return $this->serveDataUri(is_string($cached) ? $cached : null);
    }

    public function otherOrderReceipt(Request $request, OtherPaymentOrder $order)
    {
        return $this->serveDataUri($order->receipt);
    }

    protected function serveDataUri(?string $raw)
    {
        if (!is_string($raw) || trim($raw) === '') {
            abort(404);
        }

        $trimmed = trim($raw);
        if (preg_match('~^https?://~i', $trimmed)) {
            return redirect()->away($trimmed);
        }

        if (!preg_match('/^\s*data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,(.+)$/is', $trimmed, $matches)) {
            abort(404);
        }

        $mime = strtolower(trim($matches[1]));
        $binary = base64_decode($matches[2], true);
        if ($binary === false || $binary === '') {
            abort(404);
        }

        $allowedMimes = [
            'image/jpeg',
            'image/jpg',
            'image/png',
            'image/webp',
            'image/gif',
            'application/pdf',
        ];
        $contentType = in_array($mime, $allowedMimes, true) ? $mime : 'application/octet-stream';

        return response($binary, 200, [
            'Content-Type' => $contentType,
            'Cache-Control' => 'private, max-age=86400',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
