<?php

use Illuminate\Support\Facades\Route;

// The order confirmation form (signed links from GET /api/v1/orders/{order}/confirmation-links): a printable page or Excel.
Route::get('/order-confirmation/{order}.{format}', [\App\Http\Controllers\OrderConfirmationController::class, 'show'])
    ->whereNumber('order')->where('format', 'pdf|xlsx')->middleware('signed')->name('orders.confirmation');
Route::get('/order-draft-confirmation/{draft}.{format}', [\App\Http\Controllers\OrderConfirmationController::class, 'showDraft'])
    ->whereNumber('draft')->where('format', 'pdf|xlsx')->middleware('signed')->name('orders.draft-confirmation');

// The shared order page: the app page, its title and link preview naming the order (user 2026-12-22).
Route::get('/orders/summary/{token}', \App\Http\Controllers\OrderSummaryPageController::class)->where('token', '[A-Za-z0-9]{1,80}');

Route::view('/{path?}', 'app')->where('path', '^(?!api(?:/|$)).*');
