<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        if (Schema::hasTable('other_payment_orders') && !Schema::hasColumn('other_payment_orders', 'commission')) {
            Schema::table('other_payment_orders', function (Blueprint $table) {
                $table->decimal('commission', 15, 2)->default(0)->after('amount');
            });
        }

        if (Schema::hasTable('reports') && !Schema::hasColumn('reports', 'commission')) {
            Schema::table('reports', function (Blueprint $table) {
                $table->decimal('commission', 15, 2)->default(0)->after('paid_amount');
            });
        }
    }

    public function down(): void
    {
        if (Schema::hasTable('other_payment_orders') && Schema::hasColumn('other_payment_orders', 'commission')) {
            Schema::table('other_payment_orders', function (Blueprint $table) {
                $table->dropColumn('commission');
            });
        }

        if (Schema::hasTable('reports') && Schema::hasColumn('reports', 'commission')) {
            Schema::table('reports', function (Blueprint $table) {
                $table->dropColumn('commission');
            });
        }
    }
};
