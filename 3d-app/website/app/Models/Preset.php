<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;
use Throwable;

/**
 * A preset design (task 9.148): a 3DEEZI preset (user_id null, everyone sees it unless hidden) or a customer's
 * private "My preset" (only that user sees it). Before the table exists, public/media/presets.json is the list.
 */
class Preset extends Model
{
    /**
     * A 3DEEZI preset saved by hand (Studio › Save as 3DEEZI preset) shows on every garment, for everyone, phones and the
     * app too (user 30 Dec: "Correct model should show in 'All designs', just fix it."): one picture per 3D model in
     * public/media/presets/saved/<its own unique key>/<model key>.webp, drawn once in a staff member's computer browser
     * (when it is saved, or Admin › Presets › Make pictures for every garment) and sent here. Each server makes its own:
     * this folder never goes in a tar or a push.
     */
    public const SAVED = 'media/presets/saved';

    protected static function booted(): void
    {
        // (Its pictures go with it: only its own folder.)
        static::deleted(fn (Preset $preset) => $preset->dropPictures());
    }

    protected $fillable = ['slug', 'user_id', 'name', 'description', 'sport', 'garment', 'design', 'thumbnail', 'hidden', 'sort'];

    protected function casts(): array
    {
        return ['design' => 'array', 'hidden' => 'boolean', 'sort' => 'integer', 'user_id' => 'integer'];
    }

    public static function ready(): bool
    {
        try {
            return Schema::hasTable('presets');
        } catch (Throwable) {
            return false;
        }
    }

    /** The old file list (the fallback while the table is missing or holds no 3DEEZI presets). */
    public static function fileList(): array
    {
        $file = public_path('media/presets.json');
        $list = is_file($file) ? (json_decode((string) file_get_contents($file), true) ?: []) : [];

        return array_map(fn ($p) => $p + [
            'team' => true, 'mine' => false, 'thumbnail' => url('/media/presets/'.$p['id'].'.webp'),
            'sport' => null, 'garment' => $p['design']['garment'] ?? null,
        ], $list);
    }

    public static function newSlug(bool $team): string
    {
        return ($team ? 'team-' : 'my-').Str::lower(Str::random(12));
    }

    public function thumbUrl(): ?string
    {
        $t = (string) $this->thumbnail;
        if ($t === '') {
            return null;
        }

        return str_starts_with($t, 'data:') || preg_match('#^https?://#', $t) ? $t : url('/media/'.ltrim($t, '/'));
    }

    /** For the Studio's panel and the app: the old file's keys, plus key (the row id), team/mine, thumbnail, sport, garment. */
    public function present(): array
    {
        return [
            'id' => $this->slug,
            'key' => $this->id,
            'name' => $this->name,
            'description' => (string) $this->description,
            'sport' => $this->sport,
            'garment' => $this->garment,
            'design' => $this->design,
            'thumbnail' => $this->thumbUrl(),
            'team' => $this->user_id === null,
            'mine' => $this->user_id !== null,
        ] + ($this->drawable() ? ['pictures' => (object) $this->pictures()] : []);
    }

    /** The 3D models there are preset pictures for (public/media/presets/kits/<model key>_<preset id>.webp): model key => model key. */
    public static function pictureModels(): array
    {
        return self::kits()[0];
    }

    /** [model keys, preset ids] of the 3DEEZI preset pictures made beforehand (viewer/recipe/preset-pictures.cjs). */
    private static function kits(): array
    {
        static $kits = null;
        if ($kits === null) {
            $kits = [[], []];
            foreach (glob(public_path('media/presets/kits').'/*_*.webp') ?: [] as $file) {
                if (preg_match('/^([a-z0-9-]+(?:\.[A-Za-z0-9]+)*)_([a-z0-9-]+)\.webp$/', basename($file), $m)) {
                    $kits[0][$m[1]] = $m[1];
                    $kits[1][$m[2]] = true;
                }
            }
            ksort($kits[0]);
        }

        return $kits;
    }

    /** A 3DEEZI preset saved by hand that the 3D view can put on any garment: no sport of its own, no design picture, no pictures made beforehand. */
    public function drawable(): bool
    {
        $design = is_array($this->design) ? $this->design : [];

        return $this->user_id === null && ! $this->sport && empty($design['layout']) && ! isset(self::kits()[1][(string) $this->slug]);
    }

    /** Its own picture folder, named by its own unique key (none for an odd key or a customer's preset). */
    public function pictureDir(): ?string
    {
        $slug = (string) $this->slug;

        return $this->user_id === null && preg_match('/^[a-z0-9-]{1,80}$/', $slug) ? public_path(self::SAVED.'/'.$slug) : null;
    }

    /** Its pictures there: model key => address. */
    public function pictures(): array
    {
        $dir = $this->pictureDir();
        if (! $dir || ! is_dir($dir)) {
            return [];
        }
        $out = [];
        foreach (scandir($dir) ?: [] as $file) {
            if (preg_match('/^([a-z0-9-]+(?:\.[A-Za-z0-9]+)*)\.webp$/', $file, $m)) {
                $out[$m[1]] = url('/'.self::SAVED.'/'.$this->slug.'/'.$file).'?v='.@filemtime($dir.'/'.$file);
            }
        }
        ksort($out);

        return $out;
    }

    /** Removes its picture folder (and only that). */
    public function dropPictures(): void
    {
        $dir = $this->pictureDir();
        $root = realpath(public_path(self::SAVED));
        $real = $dir ? realpath($dir) : false;
        if ($root && $real && str_starts_with($real, $root.DIRECTORY_SEPARATOR) && dirname($real) === $root) {
            File::deleteDirectory($real);
        }
    }

    public function forAdmin(): array
    {
        return $this->present() + ['hidden' => (bool) $this->getAttribute('hidden'), 'sort' => $this->sort, 'updated_at' => $this->updated_at?->toIso8601String()];
    }
}
