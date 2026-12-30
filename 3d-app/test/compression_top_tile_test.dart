import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/app_controller.dart';
import 'package:three_deezi/model_flags.dart';
import 'package:three_deezi/sports_catalog.dart';

/// The user, 30 Dec (TESTER18 RESULT 513, picture row 2): American Football >
/// Compression Top opens the same long-sleeve top as on the website, the rash
/// guard's model (flag rashGuard), not the Training Tee's short-sleeve model.
/// The website's tile has the flag from its picture's extras
/// (config/catalog.php $sleeveThree); the app's tile look carries it too, so
/// AppController.applyTileModel (which reads the look without the picture)
/// keeps it.
void main() {
  List<String> flagsOf(Object? zc) => [
        for (final f in modelFlags)
          if (zc is Map && zc[f] is String) f,
      ];
  GarmentTile tile(String sportId, String name) =>
      sportWithId(sportId)!.tiles.firstWhere((t) => t.name == name);

  test('the Compression Top tile carries the rash guard model, with or '
      'without its picture', () {
    final t = tile('american-football', 'Compression Top');
    expect(garmentIds[t.garment], 'tee');
    expect(flagsOf(tileLook(t.look!)['zoneColors']), ['rashGuard']);
    final start = tileLook(t.look!, picture: t.art);
    expect(flagsOf(start['zoneColors']), ['rashGuard']);
    // Its starting look stays the website's: the 'sides' look with the
    // picture's colours, piping and sleeve "3".
    expect(start['zones'], {'sides': 'Solid'});
    expect(start['zoneColors'], {'piping': '#00c4f0', 'rashGuard': '#ffffff'});
    expect(start['secondary'], '#008ad8');
    expect((start['layers'] as List).map((l) => (l as Map)['id']),
        contains('tile-sleeve'));
  });

  test('opened on its tile, a design keeps the rash guard model', () {
    AppController af(Map<String, String> zoneColors) => AppController()
      ..sport = 'American Football'
      ..garment = 'Training Tee'
      ..productName = 'Compression Top'
      ..zoneColors = zoneColors;
    final t = tile('american-football', 'Compression Top');
    final start = Map<String, String>.from(
        tileLook(t.look!, picture: t.art)['zoneColors'] as Map);
    final fresh = af(start);
    expect(fresh.applyTileModel(), isFalse, reason: 'nothing to change');
    expect(fresh.zoneColors['rashGuard'], '#ffffff');
    // A design the app saved before (the flag was taken off) gets it back.
    final old = af({'piping': '#00c4f0'});
    expect(old.applyTileModel(), isTrue);
    expect(old.zoneColors, {'piping': '#00c4f0', 'rashGuard': '#ffffff'});
    // Another tee model's flag goes.
    final other = af({'trainingTee': '#f2e52a'});
    expect(other.applyTileModel(), isTrue);
    expect(flagsOf(other.zoneColors), ['rashGuard']);
  });

  test('the other tee tiles keep their own models', () {
    List<String> of(String sportId, String name) {
      final t = tile(sportId, name);
      return flagsOf(tileLook(t.look!)['zoneColors']);
    }

    expect(of('american-football', 'Training Tee'), ['trainingTee']);
    expect(of('american-football', "Women's tee"), ['womenTee']);
    expect(of('swimming', 'Rash guard'), ['rashGuard']);
    expect(of('fight-wear', 'Rash guard'), ['rashGuard']);
    // The Women's fitness top (the same picture) keeps its own model.
    final fit = tile('gymwear', "Women's fitness top");
    expect(flagsOf(tileLook(fit.look!, picture: fit.art)['zoneColors']),
        ['fitnessTop']);
  });
}
