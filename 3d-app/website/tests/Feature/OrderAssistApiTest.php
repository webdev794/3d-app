<?php

namespace Tests\Feature;

use App\Models\OrderAssist;
use App\Models\User;
use App\Services\OrderAssistantAi;
use App\Services\OrderFormAi;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Laravel\Sanctum\Sanctum;
use Mockery;
use Tests\TestCase;

/**
 * The Order Assistant's API (task TL-3): a sheet and design pictures in, the reply with the things to check, the
 * summary, the share page data, a branded PDF and an editable Excel out.
 */
class OrderAssistApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('local');
        $ai = Mockery::mock(OrderAssistantAi::class);
        $ai->shouldReceive('available')->andReturn(false);
        $ai->shouldNotReceive('read');
        $this->app->instance(OrderAssistantAi::class, $ai);
    }

    private function csv(): UploadedFile
    {
        $text = '';
        foreach (OrderAnalysisTest::sheet() as $row) {
            $text .= implode(',', array_map(fn ($v) => '"'.str_replace('"', '""', $v).'"', $row))."\n";
        }

        return UploadedFile::fake()->createWithContent('Reunion 2027 (1).csv', $text);
    }

    public function test_a_visitor_sends_a_sheet_and_gets_the_checks_summary_pdf_and_excel(): void
    {
        $res = $this->post('/api/v1/order-assistant', [
            'message' => 'Please collate this and make it look good',
            'files' => [$this->csv()],
            'designs' => [UploadedFile::fake()->image('Annie More Torquoise.png', 300, 300), UploadedFile::fake()->image('Committee polos.jpg', 200, 200)],
        ], ['Accept' => 'application/json'])->assertCreated();

        $data = $res->json('data');
        $this->assertSame('Reunion 2027', $data['title']);
        $this->assertSame(14, $data['analysis']['totals']['garments']);
        $this->assertStringStartsWith('14 garments from 7 orders: 13 polos', $data['summary']);
        $reply = end($data['messages'])['text'];
        $this->assertStringContainsString('I’ve analysed your order', $reply);
        $this->assertStringContainsString('"Men %XL"', $reply);
        $this->assertStringContainsString('Nobody ordered the design in "Committee polos.jpg"', implode("\n", array_column($data['analysis']['checks'], 'text')));
        $this->assertSame('3DEEZI', $data['made_by']['name']);
        $this->assertCount(2, $data['designs']);
        $token = $data['token'];
        $this->assertSame(40, strlen($token));
        $this->assertStringEndsWith('/orders/summary/'.$token, $data['links']['page']);

        // The share page's data, the picture, the PDF and the Excel open with the token alone.
        $this->getJson('/api/v1/order-assistant/'.$token)->assertOk()->assertJsonPath('data.analysis.totals.garments', 14);
        $this->get('/api/v1/order-assistant/'.$token.'/designs/0')->assertOk();
        $pdf = $this->get('/api/v1/order-assistant/'.$token.'/pdf')->assertOk()->assertHeader('Content-Type', 'application/pdf');
        $this->assertStringStartsWith('%PDF', $pdf->getContent());
        $this->assertStringContainsString('Reunion_2027_Order_Form.pdf', $pdf->headers->get('Content-Disposition'));
        $xlsx = $this->get('/api/v1/order-assistant/'.$token.'/xlsx')->assertOk();
        $path = tempnam(sys_get_temp_dir(), 'oax').'.xlsx';
        file_put_contents($path, $xlsx->getContent());
        $text = (string) app(OrderFormAi::class)->text($path, 'xlsx');
        @unlink($path);
        foreach (['Sheet "Summary"', 'Sheet "Size breakdown"', 'Sheet "Orders"', 'Sheet "Designs"', 'Sheet "Check list"', 'Annie More – Turquoise', 'Georgina Manuel', 'Possible double'] as $want) {
            $this->assertStringContainsString($want, $text);
        }
        $zip = new \ZipArchive;
        $path = tempnam(sys_get_temp_dir(), 'oax');
        file_put_contents($path, $xlsx->getContent());
        $zip->open($path);
        $this->assertStringContainsString('<f>SUM(B5:C5)</f>', (string) $zip->getFromName('xl/worksheets/sheet1.xml'), 'totals are formulas');
        $this->assertStringContainsString('<autoFilter ref="A1:L11"/>', (string) $zip->getFromName('xl/worksheets/sheet3.xml'), 'the orders have filters');
        $this->assertNotFalse($zip->getFromName('xl/media/design1.jpeg'), 'the design picture is in the Designs tab');
        $zip->close();
        @unlink($path);
    }

    public function test_more_messages_add_to_the_same_order_and_only_its_owner_may_add(): void
    {
        $token = $this->post('/api/v1/order-assistant', ['files' => [$this->csv()]], ['Accept' => 'application/json'])->json('data.token');
        $this->post('/api/v1/order-assistant/'.$token, ['message' => 'Also 4 polos: 2 x M, 2 x L'], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('data.analysis.totals.garments', 18);
        // The same sheet again replaces its lines (no double count).
        $this->post('/api/v1/order-assistant/'.$token, ['files' => [$this->csv()]], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('data.analysis.totals.garments', 18);

        $owner = User::factory()->create();
        Sanctum::actingAs($owner);
        $this->post('/api/v1/order-assistant/'.$token, ['message' => 'thanks'], ['Accept' => 'application/json'])->assertOk();
        $this->assertSame($owner->id, OrderAssist::query()->where('token', $token)->value('user_id'));
        Sanctum::actingAs(User::factory()->create());
        $this->post('/api/v1/order-assistant/'.$token, ['message' => '2 x XL'], ['Accept' => 'application/json'])->assertForbidden();
        $this->getJson('/api/v1/order-assistant/'.str_repeat('a', 40))->assertNotFound();
    }

    public function test_an_order_with_no_design_picture_or_title_says_so_and_names_its_files(): void
    {
        $data = $this->postJson('/api/v1/order-assistant', ['message' => 'Football: 3 x M, 2 x L'])->assertCreated()->json('data');
        // No design picture: the answer asks for it before Review & Approve (not "nothing looks wrong").
        $this->assertSame('artwork', $data['analysis']['checks'][0]['type']);
        $this->assertStringContainsString('add your design or artwork before you review and approve', $data['messages'][1]['text']);
        $this->assertStringNotContainsString('nothing looks wrong', $data['messages'][1]['text']);
        // No title: "Football jersey order" on the PDF and Excel, 3DEEZI_Order_Form_<date> as the file names.
        $assist = OrderAssist::where('token', $data['token'])->firstOrFail();
        $this->assertSame('Football jersey order', $assist->displayTitle());
        $day = now()->format('Y-m-d');
        $this->assertStringContainsString('filename="3DEEZI_Order_Form_'.$day.'.pdf"', $this->get('/api/v1/order-assistant/'.$data['token'].'/pdf')->assertOk()->headers->get('Content-Disposition'));
        $this->assertStringContainsString('filename="3DEEZI_Order_Form_'.$day.'.xlsx"', $this->get('/api/v1/order-assistant/'.$data['token'].'/xlsx')->assertOk()->headers->get('Content-Disposition'));

        // With a design picture the check goes.
        $more = $this->postJson('/api/v1/order-assistant/'.$data['token'], ['designs' => [UploadedFile::fake()->image('Football jersey.png', 200, 200)]])->assertOk()->json('data');
        $this->assertNotContains('artwork', array_column($more['analysis']['checks'], 'type'));
    }

    /** QA8: the sport written earlier in the chat ("10 football jerseys") is kept for a later message with none ("5 M, 5 L"). */
    public function test_the_sport_written_earlier_in_the_chat_is_not_asked_again(): void
    {
        $checks = fn (array $data) => array_column($data['analysis']['checks'], 'type');
        $token = $this->postJson('/api/v1/order-assistant', ['message' => '10 football jerseys'])->assertCreated()->json('data.token');
        $data = $this->postJson('/api/v1/order-assistant/'.$token, ['message' => '5 M, 5 L'])->assertOk()->json('data');
        $this->assertNotContains('sport', $checks($data));
        $this->assertArrayHasKey('Football jersey', $data['analysis']['totals']['by_product']);
        $this->assertArrayNotHasKey('Jersey (sport not given)', $data['analysis']['totals']['by_product']);

        // Two sports written before: not guessed, so still asked.
        $token = $this->postJson('/api/v1/order-assistant', ['message' => "10 football jerseys\n10 rugby jerseys"])->assertCreated()->json('data.token');
        $this->assertContains('sport', $checks($this->postJson('/api/v1/order-assistant/'.$token, ['message' => '5 M, 5 L'])->assertOk()->json('data')));

        // "Netball dress" before: a later jersey is no netball jersey (that is the dress, bug 2026-11-10), so still asked.
        $token = $this->postJson('/api/v1/order-assistant', ['message' => 'Netball dress x 12 size 12'])->assertCreated()->json('data.token');
        $this->assertContains('sport', $checks($this->postJson('/api/v1/order-assistant/'.$token, ['message' => 'Jerseys: 4 S, 6 M'])->assertOk()->json('data')));
    }

    /** User 2026-12-22: sizes sent after "10 football jerseys" size those jerseys, never 10 more. */
    public function test_sizes_sent_later_size_the_garments_ordered_with_no_size(): void
    {
        $sized = fn (array $data) => array_map(fn ($l) => [$l['product'], $l['size'], $l['qty']], $data['analysis']['lines']);
        $token = $this->postJson('/api/v1/order-assistant', ['message' => '10 football jerseys'])->assertCreated()->json('data.token');
        $data = $this->postJson('/api/v1/order-assistant/'.$token, ['message' => '5 M, 5 L'])->assertOk()->json('data');
        $this->assertSame([['Football jersey', 'M', 5], ['Football jersey', 'L', 5]], $sized($data));
        $this->assertSame(10, $data['analysis']['totals']['garments']);
        $this->assertNotContains('size', array_column($data['analysis']['checks'], 'type'));
        $this->assertStringContainsString('10 garments: 10 Football jerseys', end($data['messages'])['text']);

        // Named again ("Jerseys: …"), or fewer sizes than ordered (the rest still with no size).
        $token = $this->postJson('/api/v1/order-assistant', ['message' => '10 football jerseys'])->assertCreated()->json('data.token');
        $this->assertSame([['Football jersey', 'S', 4], ['Football jersey', 'M', 6]], $sized($this->postJson('/api/v1/order-assistant/'.$token, ['message' => 'Jerseys: 4 S, 6 M'])->assertOk()->json('data')));
        $token = $this->postJson('/api/v1/order-assistant', ['message' => '10 hoodies'])->assertCreated()->json('data.token');
        $this->assertSame([['Hoodie', null, 4], ['Hoodie', 'M', 6]], $sized($this->postJson('/api/v1/order-assistant/'.$token, ['message' => '6 M'])->assertOk()->json('data')));

        // Two garments with no size: the one the sizes add up to; another garment named is added as before.
        $token = $this->postJson('/api/v1/order-assistant', ['message' => "10 football jerseys\n4 football shorts"])->assertCreated()->json('data.token');
        $this->assertSame([['Football jersey', null, 10], ['Football shorts', 'M', 2], ['Football shorts', 'L', 2]], $sized($this->postJson('/api/v1/order-assistant/'.$token, ['message' => '2 M, 2 L'])->assertOk()->json('data')));
        $token = $this->postJson('/api/v1/order-assistant', ['message' => '10 football jerseys'])->assertCreated()->json('data.token');
        $this->assertSame([['Football jersey', null, 10], ['Football hoodie', 'L', 5]], $sized($this->postJson('/api/v1/order-assistant/'.$token, ['message' => '5 hoodies L'])->assertOk()->json('data')));
    }

    /** User 2026-12-22: the share link's preview (WhatsApp etc.) names the order, as the page does; other pages unchanged. */
    public function test_the_shared_page_link_preview_names_the_order(): void
    {
        $this->withoutVite();
        $token = $this->postJson('/api/v1/order-assistant', ['message' => 'Football: 3 x M, 2 x L'])->assertCreated()->json('data.token');
        $html = $this->get('/orders/summary/'.$token)->assertOk()->getContent();
        $this->assertStringContainsString('<title>Football jersey order · 3DEEZI</title>', $html);
        $this->assertStringContainsString('<meta property="og:title" content="Football jersey order · 3DEEZI" />', $html);
        $this->assertStringContainsString('<meta property="og:description" content="Order Form &amp; Production Breakdown · Made by 3DEEZI" />', $html);
        $this->assertStringContainsString('<div id="root"></div>', $html);
        foreach (['/orders/summary/'.str_repeat('a', 40), '/', '/orders/assistant'] as $path) {
            $html = $this->get($path)->assertOk()->getContent();
            $this->assertStringContainsString('<title>3DEEZI — Your sport. Your way.</title>', $html, $path);
            $this->assertStringNotContainsString('og:title', $html, $path);
        }
    }

    public function test_an_empty_message_or_a_wrong_file_is_turned_down(): void
    {
        $this->postJson('/api/v1/order-assistant', [])->assertStatus(422);
        $this->post('/api/v1/order-assistant', ['files' => [UploadedFile::fake()->create('virus.exe', 10)]], ['Accept' => 'application/json'])->assertStatus(422);
    }
}
