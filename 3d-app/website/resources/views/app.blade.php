<!doctype html>
<html lang="en">
    <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <meta name="app-base" content="{{ rtrim(url('/'), '/') }}" />
        <meta name="theme-color" content="#060b13" />
@isset($pageTitle)
        <meta name="description" content="{{ $pageDescription }}" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="3DEEZI" />
        <meta property="og:title" content="{{ $pageTitle }}" />
        <meta property="og:description" content="{{ $pageDescription }}" />
        <meta property="og:url" content="{{ $pageUrl }}" />
        <meta name="twitter:card" content="summary" />
        <meta name="twitter:title" content="{{ $pageTitle }}" />
        <meta name="twitter:description" content="{{ $pageDescription }}" />
        <title>{{ $pageTitle }}</title>
@else
        <meta name="description" content="Design your next team kit with 3DEEZI. Explore sportswear concepts, customise your kit in 3D, and keep every design in your studio." />
        <title>3DEEZI — Your sport. Your way.</title>
@endisset
        @viteReactRefresh
        @vite('resources/js/main.tsx')
    </head>
    <body>
        <div id="root"></div>
    </body>
</html>
