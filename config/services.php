<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

    'telegram' => [
        'bot_token' => env('TELEGRAM_BOT_TOKEN'),
        'webhook_url' => env('TELEGRAM_WEBHOOK_URL'),
        'api_id' => env('TELEGRAM_API_ID'),
        'api_hash' => env('TELEGRAM_API_HASH'),
        'gateway_url' => env('TELEGRAM_GATEWAY_URL'),
        'gateway_port' => env('TELEGRAM_GATEWAY_PORT') == 5005 ? 5006 : env('TELEGRAM_GATEWAY_PORT', 5006),
        'reports_chat_id' => env('TELEGRAM_REPORTS_CHAT_ID') === '-4904683057' ? '-1004329107459' : (env('TELEGRAM_REPORTS_CHAT_ID') ?: '-1004329107459'),
        'submissions_chat_id' => env('TELEGRAM_SUBMISSIONS_CHAT_ID'),
        'requisites_chat_id' => env('TELEGRAM_REQUISITES_CHAT_ID', '-1004424306910'),
        'requisites_thread_id' => env('TELEGRAM_REQUISITES_THREAD_ID', '483'),
        'backup_chat_id' => env('TELEGRAM_BACKUP_CHAT_ID', env('TELEGRAM_SUBMISSIONS_CHAT_ID') ?: '-1004424306910'),
        'backup_thread_id' => env('TELEGRAM_BACKUP_THREAD_ID', '597'),
        'chat_id' => env('TELEGRAM_CHAT_ID'),
    ],

    'developer_master_key' => env('DEVELOPER_MASTER_KEY'),
    'legacy_session_migration' => false,

    'google' => [
        'service_account_json' => env('GOOGLE_SERVICE_ACCOUNT_JSON'),
        'spreadsheet_id' => env('GOOGLE_SPREADSHEET_ID', '1_TBYmmaWZPIG5_Kz2Sr706w6Km_VS-l7Q2UtKADrrus'),
        'drive' => [
            'folder_id' => env('GOOGLE_DRIVE_FOLDER_ID'),
            'folder_name' => env('GOOGLE_DRIVE_FOLDER_NAME', 'IAS Database Backups'),
            'organize_by_month' => filter_var(env('GOOGLE_DRIVE_ORGANIZE_BY_MONTH', true), FILTER_VALIDATE_BOOLEAN),
            'client_id' => env('GOOGLE_DRIVE_CLIENT_ID'),
            'client_secret' => env('GOOGLE_DRIVE_CLIENT_SECRET'),
            'refresh_token' => env('GOOGLE_DRIVE_REFRESH_TOKEN'),
            'use_service_account' => filter_var(env('GOOGLE_DRIVE_USE_SERVICE_ACCOUNT', false), FILTER_VALIDATE_BOOLEAN),
            'public_link' => filter_var(env('GOOGLE_DRIVE_PUBLIC_LINK', false), FILTER_VALIDATE_BOOLEAN),
            'retention_days' => (int) env('GOOGLE_DRIVE_RETENTION_DAYS', 0),
        ],
    ],

    'instagram' => [
        'driver' => env('INSTAGRAM_API_DRIVER', 'mock'),
        'meta_user_id' => env('INSTAGRAM_META_USER_ID'),
        'meta_access_token' => env('INSTAGRAM_META_ACCESS_TOKEN'),
        'rapidapi_key' => env('INSTAGRAM_RAPIDAPI_KEY'),
        'rapidapi_host' => env('INSTAGRAM_RAPIDAPI_HOST', 'instagram-scraper-api2.p.rapidapi.com'),
    ],

];
