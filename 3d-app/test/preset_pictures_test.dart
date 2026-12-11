import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:three_deezi/model_flags.dart';
import 'package:three_deezi/widgets/studio_tools.dart' show TeamPresets;

import 'studio_panel_test.dart' show closeApp, openStudio;

/// Client 11 Dec (basketball-kit-app.png): the PRESETS circles showed
/// T-shirts on the Basketball kit. A 3DEEZI preset for every kit now shows on
/// the kit's own 3D model: assets/images/presets/kits/<model>_<id>.webp,
/// <model> = model_flags.dart presetPictureKey (the website's the same).
void main() {
  final general = [
    for (final p
        in (jsonDecode(File('assets/presets.json').readAsStringSync()) as List)
            .cast<Map>())
      if (TeamPresets.general(p)) '${p['id']}',
  ];

  test('the picture name: garment and model flags, sorted', () {
    expect(
      presetPictureKey('fullkit', {
        'bballSinglet': '#42444c',
        'bballBand': '#42444c',
        'bballTrim1': '#42444c',
      }),
      'fullkit.bballBand.bballSinglet',
    );
    // A choice on a model (the Rugby League jersey's V) is not a model.
    expect(
      presetPictureKey('jersey', {'fbJersey': '#000000', 'fbV': '#000000'}),
      'jersey.fbJersey',
    );
    expect(presetPictureKey('tee', const {}), 'tee');
  });

  testWidgets('the Basketball kit\'s PRESETS circles show its singlet', (
    tester,
  ) async {
    SharedPreferences.setMockInitialValues({});
    final c = await openStudio(tester, 390, 844);
    c.edit(() {
      c.sport = 'Basketball';
      c.garment = 'Full Kit';
      c.zoneColors = {
        'bballSinglet': '#42444c',
        'bballBand': '#42444c',
      };
    });
    await tester.pumpAndSettle();
    final id = general.first;
    final name = 'fullkit.bballBand.bballSinglet_$id';
    expect(
      find.byWidgetPredicate((w) {
        final k = w.key;
        return k is ValueKey<String> &&
            k.value.startsWith('preset-picture-fullkit.bballBand.bballSinglet_');
      }),
      findsWidgets,
    );
    // The picture is in the app's bundle.
    final bytes = await rootBundle.load('assets/images/presets/kits/$name.webp');
    expect(bytes.lengthInBytes, greaterThan(1000));
    expect(tester.takeException(), isNull);
    await closeApp(tester, c);
  });
}
