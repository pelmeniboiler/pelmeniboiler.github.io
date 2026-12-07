# Flags drawn for this site

Flags missing from flag-icons and hata, drawn here from their official descriptions (simple shapes, no one's
artwork copied): Artsakh (az-art), Abkhazia (ge-ab), Northern Cyprus (cy-ncy), Kurdistan (iq-kr) and
the New England pine tree ensign (us-nen: red, a white canton with a green pine; two colours, Wendy's call), Transnistria
(md-sn, the civil flag), Ichkeria (ru-ich), Sealand (gb-sea), Azawad (ml-azw), Biafra (ng-bfr),
, Chechnya (ru-ce), Gagauzia (md-ga) and Somaliland (so-sml; the shahada's lettering from hata's public-domain
drawing of the Islamic Emirate's flag, the same words). Used by build/flags.mjs. Simplified where a detail would vanish at emoji size
(Abkhazia's hand, Kurdistan's sun).

Also here: the Revolution and early America, and Israel's Ink Flag. Commons' public-domain drawings, made smaller by
svgo: the Gadsden flag (us-gad), the Green Mountain Boys (us-gmb), An Appeal to Heaven (us-aph) and the Ink Flag (il-ink). Drawn here:
the Sons of Liberty's rebellious stripes (us-sol: nine, red at both edges) and Washington's Headquarters flag (us-gwh: blue,
thirteen white six-pointed stars, 3-2-3-2-3).

arms/: national arms from Commons (public domain; CC BY 3.0 for Chad and Ireland; CC BY-SA 3.0 for the Netherlands,
Senegal, Nigeria, Sierra Leone, Monaco, Guinea, Luxembourg, Côte d'Ivoire and Donetsk; see styles/flags/LICENSE.txt), made smaller by svgo.
build/flags.mjs draws each country with a file here as its arms on white, in place of a flag that would come out
the same as others in two colours. Luxembourg's, Côte d'Ivoire's, Dagestan's, Republika Srpska's and South Ossetia's are traced
from images Wendy supplied (Luhansk's is Commons' drawing, which she sent too)
(potrace, a few flat colours each); Donetsk's (ua-dpr), Luhansk's (ua-lpr), Dagestan's (ru-da), Republika Srpska's (ba-srp), South
Ossetia's (ge-ose) and Sudan's (sd) arms stand in for their flags.

kr.svg: South Korea, flag-icons' drawing (MIT) with its taegeuk redrawn as two halves, one path each, so an
outline goes round each half; used in place of flag-icons' own.

np.svg and us-oh.svg: Nepal and Ohio, Commons' public-domain drawings, in place of flag-icons' and hata's. They
aren't rectangles, so build/flags.mjs draws them whole at their own proportions (SHAPED), not squeezed.

Wendy's picks (2026), Commons' drawings, made smaller by svgo (credits in styles/flags/LICENSE.txt): mq.svg, Martinique's
snake flag; and gone states, places, standards and battle flags: us-deseret, su (the Soviet Union), iq-isis (its Name hyphenated by EDITS),
it-spqr (drawn whole, no edge), ir-sassanid, km-a, ma-rif, sh-refreshment, rh (Rhodesia, redrawn at 4:3: three even bands, its arms scaled into the white), us-eflorida, id-aceh, ph-sulu, ph-zamboanga,
tr-byzantine (its rounded fly kept: SHAPED), es-navarre, it-tavolara, it-trieste, gb-llywelyn (the flag of Gwynedd), gb-royal, us-anv. In
arms/: the arms she marked (bo cz dz gf gh gm gw ic is lv ly mg mm mu mw md-sn rs si sk ve; no.svg for Bouvet and
Svalbard, not Norway) and Fiume's (hr-fiume, in place of a flag).

Traced or drawn here from pictures Wendy sent: eg-ayyubid.svg (traced from "علم الدولة الأيوبية.png" on Commons, CC0, by
Alasrialyafei1; its three tails kept: SHAPED), gb-nma.svg (the New Model Army's ensign, traced from her picture),
gb-cuckold.svg (Come Ovt Yov Cvckold, an English Civil War cornet: its device and words traced from her photograph, its
field and fringe drawn), cz-prague.svg (the Jews of Prague's flag, drawn from her photographs and the 2002 Israeli stamp:
the square with its scalloped tail; שמע and ישראל set in Frank Ruhl Libre, SIL OFL; the inscriptions, which hold the
Name, drawn as marks, not letters).

ir-cyrus.svg and tz-zanzibar.svg: Commons' public-domain drawings (Sodacan; SuperManu), Cyrus the Great's standard and
Zanzibar's flag of December 1963 to January 1964.

it-venice.svg: La Serenissima, the Most Serene Republic of Venice, Commons' public-domain drawing (F l a n k e r), made
smaller by svgo; its six tails kept (SHAPED).

il-idf.svg: the Israel Defense Forces' flag, Commons' drawing by Meronim for the IDF Spokesperson's Unit (CC BY-SA 3.0,
https://commons.wikimedia.org/wiki/Special:Redirect/page/15909930), made smaller by svgo, each path's transform baked into its
coordinates (the squeeze works on coordinates, so the ribbon's letters kept their places) and the stroke widths of
unstroked paths dropped (they hid the canton's outline).

ru-ad … ru-ud, ru-cr, ru-sev: Russia's republics, and Crimea and Sevastopol under their Russian flags, Commons' drawings
(credits in styles/flags/LICENSE.txt), made smaller by svgo with every transform baked into the coordinates (<use>
inlined, shapes made paths). Buryatia's soyombo is a paler yellow than its stripe, so the two can take different colours.

ru-alt … ru-zab: Russia's oblasts, krais, federal cities and okrugs, from the @russian-flags/regions npm package (credits in styles/flags/LICENSE.txt), made smaller by svgo with every transform baked
into the coordinates (inside clip paths too: Voronezh's hill is clipped). Belgorod's fields outside the cross are white (Wendy), and
Khanty-Mansi's white stripe at the fly is gone (Wendy). Its ru-khe was Ukraine's Kherson flag (Wendy spotted it).

ru-khe, ru-zap, ua-05 … ua-77: Russia's flags for Kherson and Zaporozhye (the official drawing; the package's was the
same), and Ukraine's oblasts and Kyiv, Commons' drawings Wendy downloaded,
prepared the same way (Illustrator's private data dropped). Ternopil's gradients are flat gold: the build read their
shading as dark. Donetsk's sun is placed by percentages (cx="50%"), which the flattening
now resolves against the viewBox (it had read them as 50 units and put the sun in the corner).

arms/ru-al … arms/ru-zab, arms/ru-ko: Russian regions whose flags are only stripes, triangles or waves in two colours, drawn as
their arms on white (Wendy), Commons' drawings, prepared the same way.

sh, ac, ta: Saint Helena's, Ascension's and Tristan da Cunha's flags at 4:3, so nothing squeezes their arms (Saint
Helena's shield came out mushed from the 2:1 drawings): flag-icons' sh-hl and sh-ac, and for Tristan flag-icons' field
and Union Jack with the arms of Commons' 2:1 drawing laid in, centred in the fly half and no wider than 290 (flag-icons'
own sh-ta is Saint Helena's shield again). Credits in styles/flags/LICENSE.txt.

arms/jm: Jamaica's arms, Commons' drawing Wendy sent, prepared the same way.

arms/mf: Saint Martin's old arms (Wendy: "charming, and has a silly pelican on it"), Ssolbergj's Commons drawing, which
is one embedded picture: traced into flat shapes, nine colours by k-means, each with build/trace.mjs, stacked largest
first, each layer covering its own colour and every smaller one (so no seams).
