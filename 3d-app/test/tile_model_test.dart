import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/app_controller.dart';
import 'package:three_deezi/model_flags.dart';

/// Client 2026-11-17, 571.png: a saved Football jersey design that still had
/// the Rugby League jersey's model flag showed that jersey; the tile's model
/// flags win (model_flags.dart withTileModel, AppController.applyTileModel).
void main() {
  AppController football(Map<String, String> zoneColors, {String? neck}) =>
      AppController()
        ..sport = 'Football'
        ..garment = 'Jersey'
        ..productName = 'Football jersey'
        ..zoneColors = zoneColors
        ..neck = neck;

  test('another model\'s flag goes, the tile\'s stays', () {
    final c = football({'scJersey': '#fff21a', 'fbJersey': '#ffffff'});
    expect(c.applyTileModel(), isTrue);
    expect(c.zoneColors, {'scJersey': '#fff21a'});
    expect(c.applyTileModel(), isFalse, reason: 'nothing more to change');
  });

  test('a design made before the tile had its model gets the flag', () {
    final c = football({'cuffStripe': '#e2bf3a'});
    expect(c.applyTileModel(), isTrue);
    expect(c.zoneColors['scJersey'], isNotNull);
    expect(c.zoneColors['cuffStripe'], '#e2bf3a');
  });

  test('a neck the model does not offer falls back to its own', () {
    final c = football({'scJersey': '#fff21a'}, neck: 'v');
    expect(c.applyTileModel(), isTrue);
    expect(c.neck, isNull);
  });

  test('a choice made on a model stays with it', () {
    expect(
      withTileModel(
        {'fbJersey': '#32324c', 'fbV': '#ffffff'},
        {'fbJersey': '#32324c'},
      ),
      isNull,
    );
  });

  test('a design on no tile is left alone', () {
    final c = football({'fbJersey': '#ffffff'})..productName = '';
    expect(c.applyTileModel(), isFalse);
    expect(c.zoneColors, {'fbJersey': '#ffffff'});
  });

  // (FIXER38 23 Dec, coordinator: nothing a customer saved may change.) A
  // design whose tile is gone keeps the model it was saved on.
  AppController saved(
    String sport,
    String garment,
    String productName,
    Map<String, String> zoneColors,
  ) => AppController()
    ..sport = sport
    ..garment = garment
    ..productName = productName
    ..zoneColors = zoneColors;

  test('an old Leavers polo stays the short-sleeve polo it was saved as', () {
    final c = saved('School Leavers', 'Polo', 'Leavers polo', {
      'collar': '#ffffff',
    });
    expect(c.applyTileModel(), isFalse);
    expect(c.zoneColors, {'collar': '#ffffff'});
  });

  test('an old Darts shirt keeps its button polo, never the zip one', () {
    final c = saved('Darts & Pool', 'Polo', 'Darts shirt', {
      'quarterZip': '#c9ccd1',
      'collarPiping': '#16b4f0',
    });
    expect(c.applyTileModel(), isFalse);
    expect(c.zoneColors, {'quarterZip': '#c9ccd1', 'collarPiping': '#16b4f0'});
  });

  test('an old Leavers jersey goes on the renamed tile of its model', () {
    final c = saved('School Leavers', 'Jersey', 'Leavers jersey', {
      'scJersey': '#27282a',
    })..neck = 'v';
    // (found: the tile's model does not offer the V, so it falls back)
    expect(c.applyTileModel(), isTrue);
    expect(c.neck, isNull);
    expect(c.zoneColors, {'scJersey': '#27282a'});
  });

  test('a tile chosen by name still gives its model', () {
    final c = saved('School Leavers', 'Polo', 'Zip-up leavers jersey', {
      'longsleevePolo': '#ffffff',
    });
    expect(c.applyTileModel(), isTrue);
    expect(c.zoneColors, {'lsPoloZip': '#ffffff'});
  });

  test('a design with no tile name still goes on the sport\'s own tile', () {
    final c = football({'cuffStripe': '#e2bf3a'})..productName = '';
    expect(c.applyTileModel(), isTrue);
    expect(c.zoneColors['scJersey'], isNotNull);
  });

  // (FIXER38 24 Dec) The Button-up leavers jersey's own buttons on the
  // long-sleeve polo (zoneColors placketButtons): kept by a preset like a
  // model, back with their tile, gone on another long-sleeve polo tile; the
  // preset pictures are the long-sleeve polo's.
  test('the Button-up leavers jersey keeps its own buttons', () {
    final c = saved('School Leavers', 'Polo', 'Button-up leavers jersey', {
      'longsleevePolo': '#ffffff',
    });
    expect(c.applyTileModel(), isTrue);
    expect(c.zoneColors['placketButtons'], '#ffffff');
    expect(
      keepModelFlags(c.zoneColors, {'collar': '#000000'})['placketButtons'],
      '#ffffff',
    );
    expect(presetPictureKey('polo', c.zoneColors), 'polo.longsleevePolo');
    final other = saved('Darts & Pool', 'Polo', 'Long-sleeve polo', {
      'longsleevePolo': '#ffffff',
      'placketButtons': '#ffffff',
    });
    expect(other.applyTileModel(), isTrue);
    expect(other.zoneColors, {'longsleevePolo': '#ffffff'});
  });
}
