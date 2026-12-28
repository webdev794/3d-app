<?php

namespace Tests\Feature;

use App\Models\Invoice;
use App\Models\User;
use App\Services\Pricing\BillingSettings;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Bus;
use Laravel\Sanctum\Sanctum;
use Tests\Feature\Payments\PaymentFixtures;
use Tests\TestCase;

/** Garments per sport (task 9.99, client visuals images/157.jpg and 160.jpg): config/catalog.php 'tiles'. */
class SportGarmentTilesTest extends TestCase
{
    use PaymentFixtures, RefreshDatabase;

    public function test_every_sport_has_its_own_tiles_on_real_3d_garments_or_coming_soon(): void
    {
        $garments = array_column(config('catalog.garments'), 'id');
        foreach (config('catalog.sports') as $sport) {
            $id = $sport['id'];
            $tiles = $sport['tiles'] ?? [];
            // (Headwear has its four kinds: cap, bucket hat, beanie, 5-panel cap; client mockup images/296.jpg. School Leavers
            // has its three leavers jerseys, client 23 Dec.)
            $this->assertGreaterThanOrEqual($id === 'headwear' ? 4 : (in_array($id, ['jackets', 'school-leavers'], true) ? 3 : 6), count($tiles), $id);
            // (Test limit only, not a customer rule: American football has 18 tiles with the new model tiles; coordinator 2026-11-23.)
            $this->assertLessThanOrEqual(21, count($tiles), $id);
            $names = array_column($tiles, 'name');
            $this->assertSame(count($names), count(array_unique($names)), "$id: tile names are unique");
            foreach ($tiles as $tile) {
                $where = "$id: {$tile['name']}";
                foreach (['name', 'description', 'garment', 'fit', 'image'] as $key) {
                    $this->assertArrayHasKey($key, $tile, "$where: $key");
                }
                $this->assertNotSame('', trim($tile['name']), $where);
                $this->assertNotSame('', trim($tile['description']), $where);
                $this->assertContains($tile['fit'], ['exact', 'nearest', 'soon'], $where);
                if ($tile['fit'] === 'soon') {
                    // Not selectable: no 3D garment, and the garment still to build is named.
                    $this->assertNull($tile['garment'], $where);
                    $this->assertNotEmpty($tile['future'] ?? null, $where);
                } else {
                    $this->assertContains($tile['garment'], $garments, $where);
                }
                if ($tile['fit'] === 'nearest') {
                    $this->assertNotEmpty($tile['future'] ?? null, $where);
                }
                $this->assertFileExists(public_path("media/showroom/garment-{$tile['image']}.webp"), $where);
                $this->assertFileExists(base_path("../assets/images/showroom/garment-{$tile['image']}.webp"), "$where (app)");
            }
            // The sport's garments are worked out from its tiles, in tile order (one list, never two).
            $this->assertSame(array_values(array_unique(array_filter(array_column($tiles, 'garment')))), $sport['garments'], $id);
            $this->assertNotEmpty($sport['garments'], $id);
        }
    }

    public function test_netball_and_rugby_are_the_clients_lists(): void
    {
        $sports = collect(config('catalog.sports'))->keyBy('id');
        $netball = $sports['netball']['tiles'];
        $this->assertSame(['Netball dress', 'Netball skirt', "Women's shorts", 'Singlet with bib', 'Training singlet', "Women's singlet", 'Training T-shirt', 'Netball bibs', 'Tracksuit', 'Hoodie'], array_column($netball, 'name'));
        // The dress is its own 3D garment since task 9.126, the skirt since 2026-10-29 (COMING SOON 10).
        $this->assertSame(['netball-dress', 'skirt', 'shorts', 'singlet', 'singlet', 'singlet', 'tee', 'singlet', 'trackjacket', 'hoodie'], array_column($netball, 'garment'));
        $this->assertSame('Fitted netball dress with skirt hem.', $netball[0]['description']);
        $this->assertSame(['exact', 'exact'], [$netball[0]['fit'], $netball[1]['fit']]);
        $this->assertNotSame(false, $sports['netball']['more'] ?? true);

        $league = $sports['rugby-league'];
        // (Plus the model tiles added since: Women's tee, Women's windbreaker, Puffer vest; 23-24 Nov.)
        $this->assertSame(['Rugby League Kit', 'Jersey', 'Playing Shorts', 'Socks', 'Polo', 'Training Tee', "Women's tee", 'Training Shorts', 'Hooded Tracksuit', 'Cap', 'Bucket Hat', 'Waterproof Jacket', 'Windbreaker', "Women's windbreaker", 'Puffer vest'], array_column($league['tiles'], 'name'));
        $this->assertSame('fullkit', $league['tiles'][0]['garment']);
        $this->assertSame('hood', $league['tiles'][8]['design']['trackStyle']);
        // The socks (garment 3), the cap (garment 4) and the bucket hat (garment 5) have their own 3D models.
        $this->assertSame(['socks', 'cap', 'bucket-hat'], [$league['tiles'][3]['garment'], $league['tiles'][9]['garment'], $league['tiles'][10]['garment']]);
        $this->assertFalse($league['more']);
        // Rugby (union): the same list, under its own heading.
        $union = $sports['rugby-union'];
        $this->assertSame('Rugby', $union['heading']);
        $this->assertSame('Rugby Kit', $union['tiles'][0]['name']);
        // (Plus the women's jersey and shorts on their own models after the men's (user 2026-11-16), with the men's pictures.)
        $unionNames = array_column($union['tiles'], 'name');
        $this->assertSame(["Women's rugby jersey", "Women's rugby shorts"], [$unionNames[2], $unionNames[4]]);
        $this->assertSame(array_slice(array_column($league['tiles'], 'name'), 1), array_values(array_diff(array_slice($unionNames, 1), ["Women's rugby jersey", "Women's rugby shorts"])));
    }

    /** The client's own tile pictures (images/161.jpg, 157.jpg), cut out on a transparent background (no CSS edge fade). */
    public function test_rugby_and_netball_show_the_clients_own_pictures(): void
    {
        $sports = collect(config('catalog.sports'))->keyBy('id');
        foreach (['rugby-league' => 'rugby-', 'rugby-union' => 'rugby-', 'netball' => 'netball-', 'american-football' => 'nfl-'] as $id => $prefix) {
            $images = array_column($sports[$id]['tiles'], 'image');
            // (The women's tiles (rugby jersey and shorts, user 2026-11-16; the netball women's singlet) show the men's / training
            // pictures: not counted twice.)
            // (The model tiles added since 20 Nov (Women's tee, Windbreaker, Women's windbreaker, Puffer vest, Women's shorts) show shared
            // pictures of other garments, not the client's own sport pictures: only checked to exist in both copies.)
            $shared = array_values(array_filter($images, fn ($i) => ! str_starts_with($i, $prefix)));
            foreach ($shared as $image) {
                $this->assertFileEquals(public_path("media/showroom/garment-$image.webp"), base_path("../assets/images/showroom/garment-$image.webp"), "$id: $image (app copy)");
            }
            $images = array_values(array_filter($images, fn ($i) => str_starts_with($i, $prefix)));
            // (The American football Helmet tile shows the Cap's picture until it has its own: MODELQ8 2026-11-25.)
            $own = array_column(array_filter($sports[$id]['tiles'], fn ($t) => ! str_starts_with($t['name'], "Women's") && $t['name'] !== 'Helmet' && str_starts_with($t['image'], $prefix)), 'image');
            $this->assertSame(count($own), count(array_unique($own)), "$id: one picture per tile");
            $this->assertSame([], array_values(array_diff($images, $own)), "$id: the women's tiles show pictures of the men's tiles");
            foreach ($images as $image) {
                $this->assertStringStartsWith($prefix, $image, $id);
                $file = public_path("media/showroom/garment-$image.webp");
                $this->assertFileEquals($file, base_path("../assets/images/showroom/garment-$image.webp"), "$id: $image (app copy)");
                $this->assertSame('VP8X', substr((string) file_get_contents($file, false, null, 12, 4), 0, 4), "$id: $image has an alpha channel");
            }
        }
        $this->assertSame('rugby-kit', $sports['rugby-league']['tiles'][0]['image']);
        $this->assertSame('rugby-socks', $sports['rugby-league']['tiles'][3]['image']);
    }

    /** American Football (client visual images/165.jpg): 16 tiles, names only, its own subtitle, hint and field background. */
    public function test_american_football_is_the_clients_list_with_its_own_step_settings(): void
    {
        $sports = collect(config('catalog.sports'))->keyBy('id');
        $nfl = $sports['american-football'];
        // (Plus the model tiles added since: Women's tee, Women's windbreaker, Puffer vest; the Game Pants on their model since 23 Nov.)
        $this->assertSame(['Game Kit', 'Game Jersey', 'Game Pants', 'Practice Jersey', 'Training Tee', "Women's tee", 'Training Shorts', 'Compression Top', 'Compression Shorts',
            'Game Socks', 'Hoodie', 'Varsity Jacket', 'Hooded Tracksuit', 'Waterproof Jacket', 'Windbreaker', "Women's windbreaker", 'Puffer vest', 'Cap', 'Bucket Hat', 'Beanie', 'Helmet'], array_column($nfl['tiles'], 'name'));
        $this->assertSame(['fullkit', 'nfljersey', 'shorts', 'nfljersey', 'tee', 'tee', 'shorts', 'tee', 'shorts', 'socks', 'hoodie', 'varsity', 'trackjacket', 'trackjacket', 'trackjacket', 'trackjacket', 'trackjacket', 'cap', 'bucket-hat', 'beanie', 'cap'],
            array_column($nfl['tiles'], 'garment'));
        // Every garment of the sport opens, none 'coming soon' (client 1 Dec, tasks.md): the compression shorts open on the
        // shorts ('nearest'), still naming the garment to build (the beanie is built, CP1; the pants, 23 Nov).
        foreach ([8 => 'compression-shorts'] as $i => $future) {
            $this->assertSame(['nearest', $future], [$nfl['tiles'][$i]['fit'], $nfl['tiles'][$i]['future']], $nfl['tiles'][$i]['name']);
        }
        $this->assertSame('hood', $nfl['tiles'][12]['design']['trackStyle']);
        // The football jersey (task 9.113): Game Jersey on standard fabric, Practice Jersey on mesh.
        $this->assertSame(['exact', 'Standard', 'exact', 'Mesh'], [$nfl['tiles'][1]['fit'], $nfl['tiles'][1]['design']['fabric'], $nfl['tiles'][3]['fit'], $nfl['tiles'][3]['design']['fabric']]);
        // Each jersey starts as its tile picture (task 9.154): the big 86; the game jersey's white with a cyan outline on a navy
        // body with yellow trims coloured by parts, no zones (AFJ 4 Dec item 214; AF Game Jersey colours like the photo, 18 Dec
        // -714); the practice jersey's solid cyan (FN3: #00c8ff, sampled on its picture).
        $game = $nfl['tiles'][1]['design'];
        $this->assertSame(['#20294f', 'None', '86', [], '#ffffff', 'outline'], [$game['main'], $game['pattern'], $game['number'], $game['zones'], $game['marks']['top_number']['color'], $game['marks']['top_number']['look']['style']]);
        $practice = $nfl['tiles'][3]['design'];
        $this->assertSame(['86', '#00c8ff', []], [$practice['number'], $practice['marks']['top_number']['color'], $practice['zones']]);
        $this->assertSame('Choose your game uniform, practice wear or sideline apparel.', $nfl['subtitle']);
        $this->assertSame('Select a garment to customise.', $nfl['select_hint']);
        $this->assertFalse($nfl['descriptions']);
        $this->assertFalse($nfl['more']);
        $this->assertFileExists(public_path("media/showroom/{$nfl['backdrop']}.webp"));
        $this->assertFileEquals(public_path("media/showroom/{$nfl['backdrop']}.webp"), base_path("../assets/images/showroom/{$nfl['backdrop']}.webp"));
        // Every other sport keeps the shared defaults (descriptions, stadium, no hint) unless it sets its own.
        foreach (['netball', 'rugby-league', 'rugby-union', 'football'] as $id) {
            $this->assertNotSame(false, $sports[$id]['descriptions'] ?? true, $id);
            $this->assertArrayNotHasKey('subtitle', $sports[$id], $id);
            $this->assertArrayNotHasKey('select_hint', $sports[$id], $id);
            $this->assertArrayNotHasKey('backdrop', $sports[$id], $id);
        }
        $this->getJson('/api/v1/catalog')->assertOk()
            ->assertJsonPath('data.sports.8.id', 'american-football')
            ->assertJsonPath('data.sports.8.tiles.1.name', 'Game Jersey')
            ->assertJsonPath('data.sports.8.descriptions', false)
            ->assertJsonPath('data.sports.8.select_hint', 'Select a garment to customise.');

        // A Game Jersey project (on the jersey 3D garment) keeps its name into the order line.
        Sanctum::actingAs(User::factory()->create());
        $design = ['garment' => 'jersey', 'main' => '#0b1016', 'secondary' => '#00c2cc', 'accent' => '#36e3ee', 'pattern' => 'Solid', 'productName' => 'Game Jersey'];
        $id = $this->postJson('/api/v1/projects', ['name' => 'Wildcats', 'sport' => 'american-football', 'garment' => 'jersey', 'mode' => 'dyo', 'design' => $design])
            ->assertCreated()->assertJsonPath('data.design.productName', 'Game Jersey')->json('data.id');
        $form = ['source' => 'form', ...$this->artwork(), 'contact_name' => 'Fab', 'contact_email' => 'fab@example.test', 'phone' => '0400 000 000', 'team_name' => 'Wildcats',
            'needed_by' => now()->addWeeks(6)->toDateString(), 'delivery' => 'pickup',
            'items' => [['garment' => 'jersey', 'sport' => 'american-football', 'project_id' => $id, 'sizes' => ['L' => 4]]]];
        $this->postJson('/api/v1/orders', $form, ['Idempotency-Key' => 'nfl-form-1'])->assertCreated()
            ->assertJsonPath('data.items.0.label', 'Game Jersey')
            ->assertJsonPath('data.garments.0.name', 'Game Jersey');
    }

    public function test_the_skirt_tiles_open_the_skirt_looking_like_their_picture(): void
    {
        // COMING SOON 10 (2026-10-29): the netball and tennis skirts and the hockey skort open the skirt, as their picture
        // (garment-netball-skirt.webp): black, the cyan side panels (the trim colour), no pattern.
        $sports = collect(config('catalog.sports'))->keyBy('id');
        foreach ([['netball', 'Netball skirt'], ['hockey', 'Hockey skort'], ['tennis', 'Tennis skirt']] as [$sport, $name]) {
            $tile = collect($sports[$sport]['tiles'])->firstWhere('name', $name);
            $this->assertSame(['skirt', 'exact', 'netball-skirt'], [$tile['garment'], $tile['fit'], $tile['image']], $name);
            // (The side panels' cyan as measured on the skirt picture, FM 2026-10-30.)
            // (Since 2026-11-24 the Tripo tennis skirt model on every skirt tile, look tennisSkirt from its card 49992: light blue, navy
            // side panels; MODELQ8.)
            $this->assertSame(['#8fcbe9', '#1f2a6b', 'None'], [$tile['design']['main'], $tile['design']['secondary'], $tile['design']['pattern']], $name);
            $this->assertContains('skirt', $sports[$sport]['garments'], $sport);
        }
        $this->assertContains('skirt', array_column(config('catalog.garments'), 'id'));
    }

    public function test_the_public_catalogue_sends_the_tiles(): void
    {
        $this->getJson('/api/v1/catalog')->assertOk()
            ->assertJsonPath('data.sports.4.id', 'netball')
            ->assertJsonPath('data.sports.4.tiles.0.name', 'Netball dress')
            ->assertJsonPath('data.sports.4.tiles.0.garment', 'netball-dress')
            ->assertJsonPath('data.sports.4.tiles.1.fit', 'exact')
            ->assertJsonPath('data.sports.4.tiles.1.garment', 'skirt');
    }

    public function test_a_project_keeps_the_tile_name_and_its_orders_use_it(): void
    {
        $user = User::factory()->create();
        Sanctum::actingAs($user);
        $design = ['garment' => 'singlet', 'main' => '#0b1016', 'secondary' => '#00c2cc', 'accent' => '#36e3ee', 'pattern' => 'Solid', 'productName' => 'Netball dress'];
        $id = $this->postJson('/api/v1/projects', ['name' => 'Firebirds', 'sport' => 'netball', 'garment' => 'singlet', 'mode' => 'dyo', 'design' => $design])
            ->assertCreated()->assertJsonPath('data.garment', 'singlet')->assertJsonPath('data.design.productName', 'Netball dress')->json('data.id');
        $this->postJson('/api/v1/projects', ['name' => 'Too long', 'sport' => 'netball', 'garment' => 'singlet', 'design' => ['productName' => str_repeat('x', 61)] + $design])
            ->assertJsonValidationErrors('design.productName');

        // The order form: the row is named after the design's garment.
        $form = ['source' => 'form', ...$this->artwork(), 'contact_name' => 'Fab', 'contact_email' => 'fab@example.test', 'phone' => '0400 000 000', 'team_name' => 'Firebirds',
            'needed_by' => now()->addWeeks(6)->toDateString(), 'delivery' => 'pickup',
            'items' => [['garment' => 'singlet', 'sport' => 'netball', 'fit' => 'womens', 'project_id' => $id, 'sizes' => ['M' => 3]], ['garment' => 'shorts', 'sport' => 'netball', 'sizes' => ['M' => 3]]]];
        $this->postJson('/api/v1/orders', $form, ['Idempotency-Key' => 'tile-form-1'])->assertCreated()
            ->assertJsonPath('data.items.0.label', 'Netball dress')
            ->assertJsonPath('data.garments.0.name', 'Netball dress')
            ->assertJsonPath('data.garments.1.name', 'Netball Shorts');

        // "Order this kit" in the Studio: the kit is named after it too.
        $this->postJson('/api/v1/orders', ['project_id' => $id, 'contact_name' => 'Fab', 'design_final' => true, 'names' => 'none', 'sizes' => ['M' => 2]], ['Idempotency-Key' => 'tile-kit-1'])
            ->assertCreated()->assertJsonPath('data.garments.0.garment', 'singlet')->assertJsonPath('data.garments.0.name', 'Netball dress');
        $this->getJson('/api/v1/orders')->assertOk()->assertJsonPath('data.0.garments.0.name', 'Netball dress');
    }

    public function test_the_invoice_and_its_pdf_name_the_tile(): void
    {
        Bus::withoutDispatchingAfterResponses();
        BillingSettings::flush();
        $this->rule(['kind' => 'garment', 'code' => 'singlet', 'name' => 'Singlet', 'amount_cents' => 4000]);
        $this->rule(['kind' => 'shipping', 'code' => 'AU', 'name' => 'Australia', 'amount_cents' => 1000, 'taxable' => true]);
        $user = User::factory()->create();
        Sanctum::actingAs($user);
        $design = ['garment' => 'singlet', 'main' => '#0b1016', 'secondary' => '#00c2cc', 'accent' => '#36e3ee', 'pattern' => 'Solid', 'productName' => 'Netball bibs'];
        $id = $this->postJson('/api/v1/projects', ['name' => 'Firebirds', 'sport' => 'netball', 'garment' => 'singlet', 'mode' => 'dyo', 'design' => $design])->assertCreated()->json('data.id');

        // The order form, sent: its invoice line, the pay page's invoice and the PDF say "Netball bibs".
        $form = ['source' => 'form', ...$this->artwork(), 'contact_name' => 'Fab', 'contact_email' => 'fab@example.test', 'phone' => '0400 000 000', 'team_name' => 'Firebirds',
            'needed_by' => now()->addWeeks(6)->toDateString(), 'delivery' => 'pickup',
            'items' => [['garment' => 'singlet', 'sport' => 'netball', 'project_id' => $id, 'sizes' => ['M' => 5]]]];
        $this->postJson('/api/v1/orders', $form, ['Idempotency-Key' => 'tile-invoice-1'])->assertCreated();
        $invoice = Invoice::latest('id')->first();
        $this->assertNotNull($invoice, 'a priced order gets its invoice');
        $this->assertStringContainsString('Netball bibs', json_encode($invoice->snapshot));
        $this->getJson("/api/v1/invoices/{$invoice->number}")->assertOk()->assertSee('Netball bibs');
        $pdf = $this->get("/api/v1/invoices/{$invoice->number}/pdf")->assertOk()->getContent();
        $this->assertSame(1, preg_match('/stream\n(.*?)\nendstream/s', $pdf, $page));
        $this->assertStringContainsString('(Netball bibs', (string) gzuncompress($page[1]), 'the PDF line');

        // My projects: the search finds it by the tile name (the list carries the design).
        $this->getJson('/api/v1/projects')->assertOk()->assertJsonPath('data.0.design.productName', 'Netball bibs');
    }
}
