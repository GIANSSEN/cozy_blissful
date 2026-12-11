<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;

use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

Schedule::command('reminders:send')->hourly();

// Inventory: flag expired batches, alert on low stock and expiring products.
Schedule::command('inventory:check')->dailyAt('07:00')->timezone('Asia/Manila')->withoutOverlapping();
