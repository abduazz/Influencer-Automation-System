<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('other_payment_orders', function (Blueprint $table) {
            $table->id();
            $table->foreignId('project_id')->nullable()->constrained('projects')->nullOnDelete();
            $table->foreignId('one_time_payment_id')->nullable()->constrained('one_time_payments')->nullOnDelete();
            $table->string('recipient');
            $table->text('card_or_requisites');
            $table->text('purpose');
            $table->decimal('amount', 15, 2);
            $table->date('desired_date')->nullable();
            $table->string('priority', 20)->default('normal');
            $table->text('comments')->nullable();
            $table->string('status', 40)->default('pending');
            $table->string('created_by')->nullable();
            $table->string('paid_by')->nullable();
            $table->timestamp('paid_at')->nullable();
            $table->foreignId('report_id')->nullable()->constrained('reports')->nullOnDelete();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('other_payment_orders');
    }
};
