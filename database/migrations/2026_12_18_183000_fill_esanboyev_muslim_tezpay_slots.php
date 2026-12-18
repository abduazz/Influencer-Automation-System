<?php

use App\Models\BloggerSubmission;
use App\Models\Integration;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\Log;

return new class extends Migration
{
    /**
     * Backfill 26 visually verified TezPay-merch Reels for Esanboyev Muslim (@esanboyev_m)
     * into his blogger cabinet (BloggerSubmission) and Integration->slots_config.
     *
     * Idempotent: preserves existing submitted slots and never duplicates a reel shortcode.
     */
    public function up(): void
    {
        $reelsToFill = [
            ['code' => 'DfR8B1ut4Yg', 'published_at' => '2026-11-03T13:00:57.000000Z'],
            ['code' => 'DfSI5nDNwgT', 'published_at' => '2026-11-04T12:59:46.000000Z'],
            ['code' => 'DfXJ5wjtFmL', 'published_at' => '2026-11-05T13:38:37.000000Z'],
            ['code' => 'DfpDmpTNPVx', 'published_at' => '2026-11-12T12:30:29.000000Z'],
            ['code' => 'DfuJ5uEtm9-', 'published_at' => '2026-11-14T12:04:33.000000Z'],
            ['code' => 'Dfwv8DgtYNz', 'published_at' => '2026-11-15T12:11:45.000000Z'],
            ['code' => 'Dfugi-XtHvv', 'published_at' => '2026-11-16T12:54:44.000000Z'],
            ['code' => 'Dfu4LVdNDEv', 'published_at' => '2026-11-18T12:11:44.000000Z'],
            ['code' => 'Df9AjpUN5ET', 'published_at' => '2026-11-20T06:27:49.000000Z'],
            ['code' => 'Df_vkl8tev0', 'published_at' => '2026-11-21T07:56:30.000000Z'],
            ['code' => 'DgCx5Mxt23r', 'published_at' => '2026-11-22T12:16:08.000000Z'],
            ['code' => 'DgFSHt2tuh5', 'published_at' => '2026-11-23T11:35:46.000000Z'],
            ['code' => 'DgPDU3INa96', 'published_at' => '2026-11-27T06:38:52.000000Z'],
            ['code' => 'DgUjpquNbvU', 'published_at' => '2026-11-29T09:58:17.000000Z'],
            ['code' => 'DgcMy_zNU3T', 'published_at' => '2026-12-02T09:11:39.000000Z'],
            ['code' => 'DghsFfVuzWZ', 'published_at' => '2026-12-04T12:20:39.000000Z'],
            ['code' => 'DgkBjSsOlO4', 'published_at' => '2026-12-05T10:06:36.000000Z'],
            ['code' => 'DgmzFb7un_l', 'published_at' => '2026-12-06T11:58:54.000000Z'],
            ['code' => 'DgnALU1O2pb', 'published_at' => '2026-12-06T13:52:23.000000Z'],
            ['code' => 'DgpBio_u2vB', 'published_at' => '2026-12-07T08:43:04.000000Z'],
            ['code' => 'Dgrq_IMu8WM', 'published_at' => '2026-12-08T09:24:27.000000Z'],
            ['code' => 'DgsQjwdOsoV', 'published_at' => '2026-12-08T14:53:12.000000Z'],
            ['code' => 'DguHS2puc-n', 'published_at' => '2026-12-09T08:09:51.000000Z'],
            ['code' => 'Dguj-C6OBmK', 'published_at' => '2026-12-09T12:20:50.000000Z'],
            ['code' => 'Dg4463Htliz', 'published_at' => '2026-12-13T12:35:19.000000Z'],
            ['code' => 'DhFvR9otVYs', 'published_at' => '2026-12-18T12:20:58.000000Z'],
        ];

        try {
            $integration = Integration::where(function ($q) {
                $q->whereRaw('LOWER(blogger_page_link) LIKE ?', ['%esanboyev_m%'])
                    ->orWhereRaw('LOWER(blogger_name) LIKE ?', ['%esanboyev%muslim%']);
            })
                ->whereRaw("LOWER(COALESCE(platform, '')) = ?", ['instagram'])
                ->orderBy('id')
                ->first();

            if (!$integration) {
                Log::info('Migration fill_esanboyev_muslim_tezpay_slots: target integration not found, skipping.');
                return;
            }

            $rawConfig = is_array($integration->slots_config) ? $integration->slots_config : [];
            $slotsCount = max((int) ($integration->slots_count ?: 1), count($rawConfig));

            $sub = BloggerSubmission::where('integration_id', $integration->id)->first();
            $data = ($sub && is_array($sub->data)) ? $sub->data : [];

            // Collect already-submitted Instagram shortcodes so we never create duplicates
            $existingCodes = [];
            foreach ($data as $k => $v) {
                if (preg_match('/^slot_\d+$/', (string) $k) && is_string($v) && trim($v) !== '') {
                    if (preg_match('#instagram\.com/(?:[^/]+/)?(?:reels?|p|tv)/([A-Za-z0-9_-]{5,})#i', $v, $m)) {
                        $existingCodes[$m[1]] = true;
                    }
                }
            }

            // Fill remaining empty slots in chronological order
            $filledCount = 0;
            $nextSlot = 1;
            $latestSubmittedAt = null;

            foreach ($reelsToFill as $reel) {
                $code = $reel['code'];
                if (isset($existingCodes[$code])) {
                    continue;
                }

                // Advance to next empty slot within slotsCount
                while ($nextSlot <= $slotsCount) {
                    $existingVal = $data["slot_{$nextSlot}"] ?? null;
                    if (!is_string($existingVal) || trim($existingVal) === '') {
                        break;
                    }
                    $nextSlot++;
                }

                if ($nextSlot > $slotsCount) {
                    break;
                }

                $url = "https://www.instagram.com/reel/{$code}/";
                $data["slot_{$nextSlot}"] = $url;
                $data["slot_{$nextSlot}_submitted_at"] = $reel['published_at'];
                $existingCodes[$code] = true;
                $latestSubmittedAt = $reel['published_at'];
                $filledCount++;
                $nextSlot++;
            }

            if ($filledCount === 0) {
                Log::info("Migration fill_esanboyev_muslim_tezpay_slots: all reels already present for integration #{$integration->id}.");
                return;
            }

            if ($sub) {
                $sub->update([
                    'status' => 'approved',
                    'submitted_at' => $latestSubmittedAt ?: ($sub->submitted_at ?? now()),
                    'data' => $data,
                ]);
            } else {
                BloggerSubmission::create([
                    'integration_id' => $integration->id,
                    'status' => 'approved',
                    'submitted_at' => $latestSubmittedAt ?: now(),
                    'data' => $data,
                ]);
            }

            // Sync published metadata into Integration->slots_config for Timeline/Kanban consistency
            $updatedConfig = [];
            for ($i = 1; $i <= $slotsCount; $i++) {
                $slotEntry = isset($rawConfig[$i - 1]) && is_array($rawConfig[$i - 1])
                    ? $rawConfig[$i - 1]
                    : [
                        'slot' => $i,
                        'platform' => $integration->platform ?? 'Instagram',
                        'format' => 'Reels',
                        'projectId' => (string) $integration->project_id,
                    ];

                $slotKey = "slot_{$i}";
                if (!empty($data[$slotKey]) && is_string($data[$slotKey])) {
                    $slotEntry['isPublished'] = true;
                    $slotEntry['publishedUrl'] = $data[$slotKey];
                    if (empty($slotEntry['publishedAt'])) {
                        $slotEntry['publishedAt'] = $data["{$slotKey}_submitted_at"] ?? now()->toISOString();
                    }
                }
                $updatedConfig[] = $slotEntry;
            }

            $integration->slots_config = $updatedConfig;
            $integration->saveQuietly();

            Log::info("Migration fill_esanboyev_muslim_tezpay_slots: backfilled {$filledCount} verified Reels for integration #{$integration->id} ({$integration->blogger_name}).");
        } catch (\Throwable $e) {
            Log::warning('Migration fill_esanboyev_muslim_tezpay_slots failed: ' . $e->getMessage());
        }
    }

    /**
     * Reverse the migrations.
     */
    public function down(): void
    {
        // Data backfill migration — intentionally not destructive on rollback
    }
};
