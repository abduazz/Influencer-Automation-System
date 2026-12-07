<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('one_time_payments', function (Blueprint $table) {
            $table->id();
            $table->string('recipient');
            $table->text('card_or_requisites');
            $table->text('purpose');
            $table->string('status', 40)->default('new');
            $table->string('created_by')->nullable();
            $table->timestamp('submitted_at')->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('one_time_payments');
    }
};
