<?php

namespace Tests\Feature;

use App\Models\Preset;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\File;
use Laravel\Sanctum\Sanctum;
use Tests\TestCase;

/**
 * A 3DEEZI preset saved by hand shows on every garment, for everyone (user 30 Dec: "Correct model should show in 'All
 * designs', just fix it."): a staff member's computer browser draws it on each 3D model and sends the picture here
 * (POST /presets/{key}/pictures); /presets lists them per model key. (FIXER40 m-hp40b, step 2.)
 */
class PresetPicturesTest extends TestCase
{
    use RefreshDatabase;

    private array $design = ['main' => '#d01818', 'secondary' => '#ffffff', 'accent' => '#111111', 'pattern' => 'Chevron', 'garment' => 'tee', 'zones' => [], 'layers' => []];

    /** @var string[] folders made here, removed after each test */
    private array $made = [];

    protected function tearDown(): void
    {
        foreach ($this->made as $path) {
            is_dir($path) ? File::deleteDirectory($path) : @unlink($path);
        }
        parent::tearDown();
    }

    private function teamPreset(array $extra = []): Preset
    {
        $preset = Preset::query()->create($extra + ['slug' => Preset::newSlug(true), 'user_id' => null, 'name' => 'Red tee', 'garment' => 'tee', 'design' => $this->design, 'thumbnail' => 'data:image/jpeg;base64,AAAA']);
        $this->made[] = public_path(Preset::SAVED.'/'.$preset->slug);

        return $preset;
    }

    private function picture(string $type = 'webp', int $w = 200, int $h = 200): string
    {
        $image = imagecreatetruecolor($w, $h);
        imagefilledrectangle($image, 10, 10, $w - 10, $h - 10, imagecolorallocate($image, 208, 24, 24));
        ob_start();
        $type === 'webp' ? imagewebp($image, null, 82) : ($type === 'png' ? imagepng($image) : imagejpeg($image, null, 85));
        $bytes = (string) ob_get_clean();
        imagedestroy($image);

        return 'data:image/'.($type === 'jpg' ? 'jpeg' : $type).';base64,'.base64_encode($bytes);
    }

    private function model(): string
    {
        $models = Preset::pictureModels();
        $this->assertNotEmpty($models, 'the 3DEEZI preset pictures (media/presets/kits) are there');

        return isset($models['cap.helmetModel']) ? 'cap.helmetModel' : array_key_first($models);
    }

    public function test_a_hand_saved_3deezi_preset_lists_its_pictures_the_others_do_not(): void
    {
        $preset = $this->teamPreset();
        $mine = Preset::query()->create(['slug' => Preset::newSlug(false), 'user_id' => User::factory()->create()->id, 'name' => 'Mine', 'design' => $this->design]);
        $all = collect($this->getJson('/api/v1/presets')->assertOk()->json('data'))->keyBy('id');
        $this->assertSame([], $all[$preset->slug]['pictures']);
        foreach ($all as $id => $p) {
            if ($id !== $preset->slug) {
                $this->assertArrayNotHasKey('pictures', $p, "$id is made beforehand or is a design picture");
            }
        }
        $models = $this->getJson('/api/v1/presets/models')->assertOk()->json('data');
        $this->assertSame(array_keys(Preset::pictureModels()), $models);
        $this->assertContains($this->model(), $models);
        $this->assertFalse($mine->drawable());
        $this->assertFalse($this->teamPreset(['sport' => 'netball'])->drawable());
        $this->assertFalse($this->teamPreset(['design' => $this->design + ['layout' => ['kind' => 'drawing', 'asset' => 'preset:x']]])->drawable());
    }

    public function test_staff_send_a_picture_per_3d_model_everyone_sees_it(): void
    {
        $preset = $this->teamPreset();
        $model = $this->model();
        Sanctum::actingAs(User::factory()->create(['is_admin' => true]));
        $this->postJson("/api/v1/presets/{$preset->id}/pictures", ['model' => $model, 'picture' => $this->picture()])->assertOk()->assertJsonPath('data.model', $model);
        $file = public_path(Preset::SAVED."/{$preset->slug}/{$model}.webp");
        $this->assertFileExists($file);
        $this->assertSame(IMAGETYPE_WEBP, getimagesize($file)[2]);
        // (a JPEG is kept as a WebP made here; a designer may send them too)
        Sanctum::actingAs(User::factory()->create(['is_designer' => true]));
        $other = array_values(array_diff(array_keys(Preset::pictureModels()), [$model]))[0];
        $this->postJson("/api/v1/presets/{$preset->id}/pictures", ['model' => $other, 'picture' => $this->picture('jpg')])->assertOk();
        $this->assertSame(IMAGETYPE_WEBP, getimagesize(public_path(Preset::SAVED."/{$preset->slug}/{$other}.webp"))[2]);
        $listed = collect($this->getJson('/api/v1/presets')->assertOk()->json('data'))->firstWhere('id', $preset->slug)['pictures'];
        $this->assertArrayHasKey($model, $listed);
        $this->assertArrayHasKey($other, $listed);
        $this->assertStringContainsString('/media/presets/saved/'.$preset->slug.'/'.$model.'.webp?v=', $listed[$model]);
    }

    public function test_only_staff_only_3deezi_presets_drawn_here_only_known_models_only_real_pictures(): void
    {
        $preset = $this->teamPreset();
        $model = $this->model();
        $send = fn (array $body, ?Preset $p = null) => $this->postJson('/api/v1/presets/'.($p ?? $preset)->id.'/pictures', $body + ['model' => $model, 'picture' => $this->picture()]);
        $send([])->assertUnauthorized();
        Sanctum::actingAs(User::factory()->create());
        $send([])->assertNotFound();
        Sanctum::actingAs($staff = User::factory()->create(['is_admin' => true]));
        $mine = Preset::query()->create(['slug' => Preset::newSlug(false), 'user_id' => $staff->id, 'name' => 'Mine', 'design' => $this->design]);
        $send([], $mine)->assertNotFound();
        $general = Preset::query()->whereNull('user_id')->where('slug', 'electric-chevron')->first();
        if ($general && glob(public_path('media/presets/kits/*_electric-chevron.webp'))) {
            $send([], $general)->assertNotFound(); // (made beforehand for every model)
        }
        $this->postJson('/api/v1/presets/999999/pictures', ['model' => $model, 'picture' => $this->picture()])->assertNotFound();
        foreach (['no-such-model', '../kits/cap', 'cap/../../x', 'CAP', 'cap.helmetModel/..', ''] as $bad) {
            $send(['model' => $bad])->assertUnprocessable();
        }
        $send(['picture' => 'data:image/webp;base64,'.base64_encode('not a picture at all')])->assertUnprocessable();
        $send(['picture' => $this->picture('png')])->assertUnprocessable();
        $send(['picture' => 'data:image/png;base64,'.substr($this->picture(), strlen('data:image/webp;base64,'))])->assertUnprocessable();
        $send(['picture' => 'data:image/svg+xml;base64,'.base64_encode('<svg/>')])->assertUnprocessable();
        $send(['picture' => $this->picture('webp', 900, 900)])->assertUnprocessable();
        $send(['picture' => 'data:image/webp;base64,'.str_repeat('A', 300001)])->assertUnprocessable();
        $this->assertDirectoryDoesNotExist(public_path(Preset::SAVED.'/'.$preset->slug));
        $this->assertFileDoesNotExist(public_path(Preset::SAVED.'/'.$mine->slug));
    }

    public function test_deleting_a_preset_removes_its_own_pictures_only(): void
    {
        [$a, $b] = [$this->teamPreset(), $this->teamPreset()];
        $model = $this->model();
        Sanctum::actingAs(User::factory()->create(['is_admin' => true]));
        foreach ([$a, $b] as $p) {
            $this->postJson("/api/v1/presets/{$p->id}/pictures", ['model' => $model, 'picture' => $this->picture()])->assertOk();
        }
        $this->deleteJson("/api/v1/presets/{$a->id}")->assertOk();
        $this->assertDirectoryDoesNotExist(public_path(Preset::SAVED.'/'.$a->slug));
        $this->assertFileExists(public_path(Preset::SAVED."/{$b->slug}/{$model}.webp"));
        // (Admin › Presets › delete too)
        $this->deleteJson("/api/v1/admin/presets/{$b->id}")->assertOk();
        $this->assertDirectoryDoesNotExist(public_path(Preset::SAVED.'/'.$b->slug));
    }

    public function test_when_the_folder_cannot_be_written_the_pages_keep_working(): void
    {
        $preset = $this->teamPreset();
        File::ensureDirectoryExists(public_path(Preset::SAVED));
        file_put_contents(public_path(Preset::SAVED.'/'.$preset->slug), 'in the way'); // its folder cannot be made
        Sanctum::actingAs(User::factory()->create(['is_admin' => true]));
        $this->postJson("/api/v1/presets/{$preset->id}/pictures", ['model' => $this->model(), 'picture' => $this->picture()])->assertStatus(503);
        $this->assertSame([], collect($this->getJson('/api/v1/presets')->assertOk()->json('data'))->firstWhere('id', $preset->slug)['pictures']);
    }
}
