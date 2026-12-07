<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (!Schema::hasTable('other_payment_orders')) {
            return;
        }

        if (!Schema::hasColumn('other_payment_orders', 'receipt')) {
            Schema::table('other_payment_orders', function (Blueprint $table) {
                $table->longText('receipt')->nullable()->after('comments');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('other_payment_orders') && Schema::hasColumn('other_payment_orders', 'receipt')) {
            Schema::table('other_payment_orders', function (Blueprint $table) {
                $table->dropColumn('receipt');
            });
        }
    }
};
