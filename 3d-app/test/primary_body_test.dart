import 'package:flutter/painting.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:three_deezi/app_controller.dart';
import 'package:three_deezi/model_flags.dart';

/// (23 Dec 2026, the user: "A red Primary must turn the body red".) A design
/// saved while its tile's look fixed the body colour changes once to the new
/// way when opened: the Primary takes that body colour and the fixed body
/// goes (model_flags.dart primaryBodyOf, AppController.applyTileModel), as
/// the website's withPrimaryBody (modelFlags.ts).
void main() {
  const waterproof = {
    'main': '#24272b',
    'zoneColors': {'waterproofJacket': '#ffffff', 'zip': '#16b4f0'},
  };

  test('the old fixed body becomes the Primary', () {
    expect(
      primaryBodyOf('trackjacket', {
        'waterproofJacket': '#ffffff',
        'body': '#24272B',
      }, waterproof, '#27282a'),
      '#24272b',
    );
  });

  test('a body the customer chose stays', () {
    expect(
      primaryBodyOf('trackjacket', {
        'waterproofJacket': '#ffffff',
        'body': '#ff0000',
      }, waterproof, '#27282a'),
      isNull,
    );
  });

  test('a tile that still fixes the body, or another one, is left alone', () {
    expect(
      primaryBodyOf(
        'trackjacket',
        {'womenWindbreaker': '#ffffff', 'body': '#459a8f'},
        {
          'main': '#459a8f',
          'zoneColors': {'womenWindbreaker': '#ffffff', 'body': '#459a8f'},
        },
        '#27282a',
      ),
      isNull,
    );
    // The Tennis dress (Primary #27282a, never a fixed body).
    expect(
      primaryBodyOf('netball-dress', {'body': '#30508a'}, {
        'main': '#27282a',
        'zoneColors': <String, String>{},
      }, '#27282a'),
      isNull,
    );
    expect(
      primaryBodyOf('jersey', {'body': '#24272b'}, waterproof, '#27282a'),
      isNull,
    );
  });

  AppController waterproofJacket(Map<String, String> zoneColors) =>
      AppController()
        ..sport = 'Rugby League'
        ..garment = 'Track jacket'
        ..productName = 'Waterproof Jacket'
        ..mainColor = const Color(0xff27282a)
        ..zoneColors = zoneColors;

  test('a saved Waterproof Jacket opened in the Studio: once', () {
    final c = waterproofJacket({
      'waterproofJacket': '#ffffff',
      'body': '#24272b',
      'zip': '#16b4f0',
    });
    expect(c.applyTileModel(), isTrue);
    expect(c.mainColor, const Color(0xff24272b));
    expect(c.zoneColors.containsKey('body'), isFalse);
    expect(c.zoneColors['zip'], '#16b4f0');
    expect(c.applyTileModel(), isFalse, reason: 'nothing more to change');
    // A body colour the customer picks afterwards stays.
    c.zoneColors = {...c.zoneColors, 'body': '#24272b'};
    expect(c.applyTileModel(), isFalse);
    expect(c.zoneColors['body'], '#24272b');
  });

  test('a Primary gradient keeps the fixed body', () {
    final c = waterproofJacket({'waterproofJacket': '#ffffff', 'body': '#24272b'})
      ..gradient = {'from': '#ff0000', 'to': '#0000ff', 'angle': 90};
    expect(c.applyTileModel(), isFalse);
    expect(c.zoneColors['body'], '#24272b');
  });

  test('a body the customer chose on a saved design stays', () {
    final c = waterproofJacket({'waterproofJacket': '#ffffff', 'body': '#ff0000'});
    expect(c.applyTileModel(), isFalse);
    expect(c.zoneColors['body'], '#ff0000');
    expect(c.mainColor, const Color(0xff27282a));
  });

  test('a Primary the customer chose stays, with the body (24 Dec, -762)', () {
    expect(
      primaryBodyOf('trackjacket', {
        'waterproofJacket': '#ffffff',
        'body': '#24272b',
      }, waterproof, '#c00000'),
      isNull,
    );
    final c = waterproofJacket({'waterproofJacket': '#ffffff', 'body': '#24272b'})
      ..mainColor = const Color(0xffc00000);
    c.applyTileModel();
    expect(c.mainColor, const Color(0xffc00000));
    expect(c.zoneColors['body'], '#24272b');
  });
}
