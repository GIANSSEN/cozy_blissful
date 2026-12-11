<?php

return [
    /*
    | Master switch for the inventory module. When false the inventory API
    | answers 404 and completing a booking never touches stock.
    */
    'enabled' => (bool) env('INVENTORY_ENABLED', false),

    /* Batches expiring within this many days are reported as "expiring". */
    'expiry_warning_days' => (int) env('INVENTORY_EXPIRY_WARNING_DAYS', 30),

    /* The salon's local time zone: "today" for expiry and the daily check. */
    'timezone' => env('INVENTORY_TIMEZONE', 'Asia/Manila'),

    /*
    | Permission names. Admins have all of them; staff get view-inventory and
    | receive-deliveries by default (and can enter and submit stock counts).
    */
    'permissions' => [
        'view-inventory',
        'manage-inventory',
        'receive-deliveries',
        'manage-suppliers',
        'approve-stock-counts',
        'view-inventory-reports',
    ],

    'staff_defaults' => ['view-inventory', 'receive-deliveries'],
];
