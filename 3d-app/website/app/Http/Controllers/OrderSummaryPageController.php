<?php

namespace App\Http\Controllers;

use App\Models\OrderAssist;
use Illuminate\Contracts\View\View;
use Illuminate\Support\Facades\Schema;
use Throwable;

/**
 * The shared order page (/orders/summary/{token}, the share link): the same app page, its title and link preview
 * (WhatsApp and others read the page's own HTML, not the app) naming the order as the page does: "Football jersey
 * order · 3DEEZI", "Order Form & Production Breakdown · Made by 3DEEZI". Nothing the page itself does not show.
 * User 2026-12-22.
 */
class OrderSummaryPageController extends Controller
{
    public function __invoke(string $token): View
    {
        $assist = null;
        try {
            $assist = Schema::hasTable('order_assists') ? OrderAssist::query()->where('token', $token)->first() : null;
        } catch (Throwable $e) {
            report($e);
        }
        if (! $assist) {
            return view('app');
        }

        return view('app', [
            'pageTitle' => $assist->displayTitle().' · 3DEEZI',
            'pageDescription' => 'Order Form & Production Breakdown · Made by '.$assist->brandName(),
            'pageUrl' => url('/orders/summary/'.$assist->token),
        ]);
    }
}
