import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/ai_service.dart';
import 'package:three_deezi/project_sync.dart';
import 'package:three_deezi/screens/create_home.dart';
import 'package:three_deezi/sports_catalog.dart';
import 'package:three_deezi/widgets/ai_stage.dart';
import 'package:three_deezi/widgets/category_icon.dart';

/// The app's sports list (lib/sports_catalog.dart) against the website's
/// config/catalog.php, and every category's pictures and symbol (task 9.79).
void main() {
  // The website's sports (config/catalog.php): id, group, style hint, heading,
  // "More teamwear" and the garment tiles ($tile, $near and $soon calls).
  // (A name with an apostrophe is written in double quotes there, as
  // "Women's fitness top": read as the single-quoted form.)
  final php = File('website/config/catalog.php')
      .readAsStringSync()
      .replaceAllMapped(
        RegExp(r'"([^"\$]*)"'),
        (m) => "'${m[1]!.replaceAll("'", r"\'")}'",
      );
  final block = php.substring(
    php.indexOf(r'$sports = ['),
    php.indexOf('\nreturn ['),
  );
  final starts = [
    for (final m in RegExp(r"\['id' => '").allMatches(block)) m.start,
    block.length,
  ];
  const str = r"'((?:[^'\\]|\\.)*)'";
  String? field(String text, String key) =>
      RegExp("'$key' => $str").firstMatch(text)?[1]?.replaceAll(r"\'", "'");
  final tileCall = RegExp(
    r'\$(tile|near|soon)\(' +
        str +
        ', ' +
        str +
        // (A tile's track style given straight, or (since 23 Nov) with its model's look: $look('x', ['trackStyle' => 'hood']).)
        r"((?:, '[^']*')*)\)( \+ \['design' => (?:\['trackStyle' => '(\w+)'\]|\$look\('\w+', \['trackStyle' => '(\w+)'\]\))\])?",
  );
  final website = [
    for (var i = 0; i + 1 < starts.length; i++)
      (String text) {
        return (
          id: field(text, 'id')!,
          name: field(text, 'name')!,
          group: field(text, 'group')!,
          prompt: field(text, 'prompt'),
          heading: field(text, 'heading'),
          more: !text.contains("'more' => false"),
          subtitle: field(text, 'subtitle'),
          selectHint: field(text, 'select_hint'),
          descriptions: !text.contains("'descriptions' => false"),
          backdrop: field(text, 'backdrop'),
          // The AI designer's marking rules (netball: no names or numbers,
          // position letters instead).
          names: !text.contains("'names' => false"),
          numbers: !text.contains("'numbers' => false"),
          positions: [
            for (final p in RegExp(r"'([^']*)'").allMatches(
              RegExp(r"'positions' => \[([^\]]*)\]").firstMatch(text)?[1] ?? '',
            ))
              p[1]!,
          ],
          tiles: [
            for (final m in tileCall.allMatches(text))
              (
                kind: m[1]!,
                name: m[2]!.replaceAll(r"\'", "'"),
                description: m[3]!.replaceAll(r"\'", "'"),
                args: [
                  for (final a in RegExp(r"'([^']*)'").allMatches(m[4]!)) a[1]!,
                ],
                trackStyle: m[6] ?? m[7],
              ),
          ],
        );
      }(block.substring(starts[i], starts[i + 1])),
  ];
  const garmentIds = {
    'Jersey': 'jersey',
    'Full Kit': 'fullkit',
    'Shorts': 'shorts',
    'Training Tee': 'tee',
    'Singlet': 'singlet',
    'Netball dress': 'netball-dress',
    'Football jersey': 'nfljersey',
    'Compression top': 'compression',
    'Shooting shirt': 'shooting-shirt',
    'Socks': 'socks',
    'Cap': 'cap',
    '5 panel cap': 'five-panel-cap',
    'Beanie': 'beanie',
    'Skirt': 'skirt',
    'Bucket hat': 'bucket-hat',
    'Polo': 'polo',
    'Polo with pocket': 'pocketpolo',
    'Hoodie': 'hoodie',
    'Zip hoodie': 'ziphoodie',
    'Varsity jacket': 'varsity',
    'Track jacket': 'trackjacket',
  };

  test('the same categories as the website, with the same groups, garments '
      'and style hints', () {
    expect(website.length, sportCategories.length);
    expect(sportCategories.length, greaterThanOrEqualTo(29));
    for (final w in website) {
      final s = sportWithId(w.id);
      expect(s, isNotNull, reason: w.id);
      // The same name as on the website (27 Nov: "Hockey", not "Ice Hockey").
      expect(s!.name, w.name, reason: w.id);
      expect(s.group, w.group, reason: w.id);
      expect(s.hint, w.prompt, reason: w.id);
      expect(s.heading, w.heading, reason: w.id);
      expect(s.more, w.more, reason: w.id);
      // The garment step's own settings (American Football, images/165.jpg).
      expect(s.subtitle, w.subtitle, reason: w.id);
      expect(s.selectHint, w.selectHint, reason: w.id);
      expect(s.descriptions, w.descriptions, reason: w.id);
      expect(s.backdrop, w.backdrop, reason: w.id);
      expect(s.names, w.names, reason: w.id);
      expect(s.numbers, w.numbers, reason: w.id);
      expect(s.positions, w.positions, reason: w.id);
      if (s.backdrop != null) {
        expect(
          File('assets/images/showroom/${s.backdrop}.webp').existsSync(),
          isTrue,
          reason: w.id,
        );
      }
      // The same garment tiles (task 9.99): names, descriptions, 3D garments,
      // fit, the garment still to build, the picture and the track style.
      expect(s.tiles.length, w.tiles.length, reason: w.id);
      // (Headwear has its four kinds, client mockup 296.jpg; School Leavers its
      // three leavers jerseys, client 23 Dec.)
      expect(
        w.tiles.length,
        greaterThanOrEqualTo(
          w.id == 'headwear'
              ? 4
              : w.id == 'jackets' || w.id == 'school-leavers'
              ? 3
              : 6,
        ),
        reason: w.id,
      );
      for (var i = 0; i < w.tiles.length; i++) {
        final a = s.tiles[i], b = w.tiles[i], why = '${w.id} ${b.name}';
        expect(a.name, b.name, reason: why);
        expect(a.description, b.description, reason: why);
        expect(a.trackStyle, b.trackStyle, reason: why);
        final (fit, garment, future, art) = switch (b.kind) {
          'tile' => (
            'exact',
            b.args[0],
            null,
            b.args.elementAtOrNull(1) ?? b.args[0],
          ),
          'near' => (
            'nearest',
            b.args[0],
            b.args[1],
            b.args.elementAtOrNull(2) ?? b.args[0],
          ),
          _ => ('soon', null, b.args[0], b.args[1]),
        };
        expect(a.fit, fit, reason: why);
        expect(garmentIds[a.garment], garment, reason: why);
        expect(a.future, future, reason: why);
        expect(a.art, art, reason: why);
      }
    }
    // Ids and names are unique; the old sports keep theirs.
    expect(
      {for (final s in sportCategories) s.id}.length,
      sportCategories.length,
    );
    expect(
      {for (final s in sportCategories) s.name}.length,
      sportCategories.length,
    );
    expect(ProjectSync.sports['Football'], 'football');
    expect(ProjectSync.sports['Hockey'], 'hockey');
    expect(ProjectSync.sports['Training'], 'training');
    // (Designs saved under the old app names still find their sport.)
    expect(ProjectSync.sports['Soccer'], 'football');
    expect(ProjectSync.sports['Ice Hockey'], 'hockey');
    expect(ProjectSync.sports['Training / Gym'], 'training');
    expect(sportNamed('Ice Hockey')?.id, 'hockey');
    expect(ProjectSync.sports['American Football'], 'american-football');
    expect(ProjectSync.sports['Darts & Pool'], 'darts');
    // Netball's rules are read from the website's list, not left out.
    final netball = website.firstWhere((w) => w.id == 'netball');
    expect(netball.names, isFalse);
    expect(netball.numbers, isFalse);
    expect(netball.positions, ['GS', 'GA', 'WA', 'C', 'WD', 'GD', 'GK']);
  });

  test('netball Training singlet tile: "GA" front and back, no name or number, as the Singlet with bib (user 22 Dec)', () {
    final tiles = GarmentScreen.tilesFor('Netball');
    Map<String, dynamic> lookOf(String name) {
      final t = tiles.firstWhere((t) => t.name == name);
      return tileLook(t.look!, picture: t.art);
    }

    List<String> letters(Map<String, dynamic> look) => [
      for (final l in (look['layers'] as List).cast<Map>())
        if ('${l['id']}'.startsWith('tile-position')) '${l['side']} ${l['text']}',
    ];
    for (final name in ['Singlet with bib', 'Training singlet']) {
      final look = lookOf(name);
      expect(letters(look), ['front GA', 'back GA'], reason: name);
      final marks = look['marks'] as Map;
      expect(marks['top_name'], {'hidden': true}, reason: name);
      expect(marks['top_number'], {'hidden': true}, reason: name);
    }
    // Its own logo places stay; the Women's singlet (the same picture) is unchanged.
    expect((lookOf('Training singlet')['marks'] as Map)['top_crest'], {'x': 0.075, 'y': 0.56, 'scale': 0.7});
    expect(letters(lookOf("Women's singlet")), isEmpty);
    // As the website's config/catalog.php.
    final php = File('website/config/catalog.php').readAsStringSync();
    final website = RegExp(r"\$looks\['bladesSidesModel'\] = \[(.*?)\] \+ \$looks\['bladesSides'\];", dotAll: true).firstMatch(php)?.group(1) ?? '';
    expect(website, contains("'top_name' => ['hidden' => true], 'top_number' => ['hidden' => true]"));
    expect("'text' => 'GA'".allMatches(website).length, 2);
  });

  test('the Singlet with bib picture: its logo and wordmark at the website\'s height (0.53), whichever look opens it (user 22 Dec)', () {
    double y(Map<String, dynamic> look, String mark) => ((look['marks'] as Map)[mark] as Map)['y'] as double;
    final tile = GarmentScreen.tilesFor('Netball').firstWhere((t) => t.name == 'Singlet with bib');
    for (final look in [
      tileLook(tile.look!, picture: tile.art),
      // (the Studio's garment list from another sport opens the picture's own look)
      tileLook(pictureLooks['netball-singlet-bib']!, picture: 'netball-singlet-bib'),
    ]) {
      expect([y(look, 'top_wordmark'), y(look, 'top_crest')], [0.53, 0.53]);
    }
    // Other pictures with position letters keep theirs.
    final dress = tileLook(pictureLooks['netball-dress']!, picture: 'netball-dress');
    expect([y(dress, 'top_wordmark'), y(dress, 'top_crest')], [0.58, 0.58]);
    // As the website's config/catalog.php $pictureExtras.
    final php = File('website/config/catalog.php').readAsStringSync();
    expect(php, contains("'netball-singlet-bib' => array_replace_recursive(\$letters('GA'), ['marks' => ['top_wordmark' => ['y' => 0.53], 'top_crest' => ['y' => 0.53]]])"));
  });

  test('every category has its pictures, symbol, AI tile and garments', () {
    for (final s in sportCategories) {
      expect(
        File('assets/images/showroom/kit-${s.id}.webp').existsSync(),
        isTrue,
        reason: 'kit picture ${s.id}',
      );
      expect(
        File('assets/images/ai_designer/sport-${s.id}.webp').existsSync(),
        isTrue,
        reason: 'AI tile ${s.id}',
      );
      expect(
        categoryOutlines.containsKey(categorySymbol(s.id)),
        isTrue,
        reason: 'symbol ${s.id}',
      );
      expect(s.garments, isNotEmpty);
      for (final g in s.garments) {
        expect(
          garmentTiles.any((t) => t.$1 == g),
          isTrue,
          reason: '$g ${s.id}',
        );
      }
    }
    // The AI JSON schema's sport list covers them all; the AI row every sport that is
    // offered (a hidden one, Lacrosse since 8 Dec, is left out).
    expect(designSports, [for (final s in sportCategories) s.name]);
    expect(aiQuickSports.map((t) => t.id).toSet(), {
      for (final s in sportCategories)
        if (!s.hidden) s.id,
    });
    expect(aiQuickSports.take(3).map((t) => t.label), [
      'Rugby League',
      'Rugby Union',
      'Netball',
    ]);
    expect(dyoSports.length, sportCategories.where((s) => !s.hidden).length);
  });

  // (FIXER28 17 Dec, client-1217: the AI designer names the chosen tile,
  // as the website's AiController::tileForAi.)
  test('the chosen tile as the AI gets it', () {
    final top = tileForAi('Gymwear', "Women's fitness top", 'Compression top');
    expect(top, startsWith("Women's fitness top: Cropped long-sleeve"));
    expect(top, contains('open front'));
    expect(
      tileForAi('AFL', 'AFL guernsey', 'Singlet'),
      'AFL guernsey: Sleeveless match guernsey with your number',
    );
    // Any sport's tile; no tile for a typed name or another garment.
    expect(tileNamed('Training', "women's FITNESS top", 'Compression top'),
        isNotNull);
    expect(tileForAi('AFL', 'AFL guernsey', 'Jersey'), isNull);
    expect(tileForAi('Gymwear', 'My own top', 'Compression top'), isNull);
    expect(tileForAi('Gymwear', '', 'Compression top'), isNull);
  });

  test('briefs find the new sports; the old words still work', () {
    expect(
      sportInBrief('navy american football jersey')?.id,
      'american-football',
    );
    expect(sportInBrief('golf polo for our club day')?.id, 'golf');
    expect(sportInBrief('tennis dress, white and green')?.id, 'tennis');
    expect(sportInBrief('athletics singlet for nationals')?.id, 'athletics');
    expect(sportInBrief('swim club deck coat')?.id, 'swimming');
    expect(sportInBrief('darts shirt with my name')?.id, 'darts');
    expect(sportInBrief('baseball jersey with pinstripes')?.id, 'softball');
    expect(sportInBrief('soccer kit in red')?.id, 'football');
    expect(sportInBrief('a touch of gold on the sleeves'), isNull);
    expect(sportInBrief('boxing club gear')?.id, 'fight-wear');
    expect(sportInBrief('gym singlet')?.id, 'training');
  });

  test(
    'the AI gets the style hint with the sport; old sports read as before',
    () {
      expect(sportForAi('Rugby League'), 'Rugby League');
      expect(sportForAi('Golf'), startsWith('Golf (golf: '));
      expect(sportForAi('Someone else'), 'Someone else');
    },
  );

  test('the garment step offers the sport\'s own tiles and More teamwear', () {
    // The client's Netball list (images/157.jpg).
    expect(GarmentScreen.tilesFor('Netball').map((t) => t.name), [
      'Netball dress',
      'Netball skirt',
      "Women's shorts",
      'Singlet with bib',
      'Training singlet',
      "Women's singlet",
      'Training T-shirt',
      'Netball bibs',
      'Tracksuit',
      'Hoodie',
    ]);
    expect(GarmentScreen.tilesFor('Netball').first.garment, 'Netball dress');
    // The skirt has its own 3D skirt since 2026-10-29 (COMING SOON 10).
    expect(GarmentScreen.tilesFor('Netball')[1].soon, isFalse);
    expect(GarmentScreen.tilesFor('Netball')[1].garment, 'Skirt');
    // More teamwear: the 3D garments Netball's own tiles do not use.
    expect(GarmentScreen.moreFor('Netball').map((t) => t.garment), [
      'Full Kit',
      'Jersey',
      'Football jersey',
      'Compression top',
      'Shooting shirt',
      'Socks',
      'Cap',
      '5 panel cap',
      'Bucket hat',
      'Beanie',
      'Polo',
      'Polo with pocket',
      'Zip hoodie',
      'Varsity jacket',
    ]);
    // The client's Rugby League list (images/160.jpg): 11 tiles, all shown (plus the model tiles added since: Women's tee,
    // Women's windbreaker, Puffer vest; 23-24 Nov).
    final league = GarmentScreen.tilesFor('Rugby League');
    expect(league.length, 15);
    expect(league.first.name, 'Rugby League Kit');
    expect(league.first.garment, 'Full Kit');
    expect(league[8].trackStyle, 'hood');
    expect(GarmentScreen.moreFor('Rugby League'), isEmpty);
    expect(sportWithId('rugby-union')!.heading, 'Rugby');
    // A sport's garments are worked out from its tiles.
    // (Client 2026-11-17, 582: both Darts & Pool polos on the polo model.)
    expect(sportWithId('darts')!.garments, [
      'Polo',
      'Training Tee',
      'Hoodie',
      'Zip hoodie',
      'Cap',
    ]);
    expect(
      GarmentScreen.tilesFor('Unknown sport').map((t) => t.garment),
      garmentTiles.map((t) => t.$1),
    );
    // Every tile's picture is in the app.
    for (final s in sportCategories) {
      for (final t in s.tiles) {
        expect(
          File('assets/images/showroom/garment-${t.art}.webp').existsSync(),
          isTrue,
          reason: '${s.id} ${t.name}',
        );
      }
    }
  });
}
