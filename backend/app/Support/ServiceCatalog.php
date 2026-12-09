<?php

namespace App\Support;

/**
 * The bookable (priced) service menu shown on the public landing page.
 *
 * Keep this list in sync with frontend/src/lib/serviceCatalog.js — the cart
 * hands services to the booking form BY NAME, so every priced landing-page
 * service must exist in the `services` table with exactly the same name.
 *
 * Photos are from Unsplash (free Unsplash License) and were checked against
 * each service name.
 */
final class ServiceCatalog
{
    public const MASSAGE = 'Massage Therapy';
    public const SPA = 'Spa & Facial';
    public const NAILS = 'Nail Care';

    /**
     * name, category, price (PHP), duration (minutes), Unsplash photo id,
     * description — and optionally a crop focus (default "entropy").
     *
     * @var list<array{0:string,1:string,2:float,3:int,4:string,5:string,6?:string}>
     */
    private const ITEMS = [
        // ── Massage Therapy ──────────────────────────────────────────────
        ['Swedish Massage', self::MASSAGE, 749, 60, '1639162906614-0603b0ae95fd', 'Classic full-body massage with long, gliding strokes to melt everyday tension.'],
        ['Deep Tissue Massage', self::MASSAGE, 849, 60, '1741522509438-a120c0bb5e88', 'Firm, slow pressure that reaches deep muscle layers and chronic tightness.'],
        ['Traditional Massage', self::MASSAGE, 749, 60, '1745327883508-b6cd32e5dde5', 'Balanced, moderate-pressure massage for everyday relaxation and recovery.'],
        ['Thai Massage', self::MASSAGE, 849, 60, '1775133262667-316bd4d9e5b5', 'Assisted stretching and acupressure to restore flexibility and energy flow.'],
        ['Post Natal Massage', self::MASSAGE, 899, 60, '1519824145371-296894a0daa9', 'Gentle restorative therapy supporting mothers as they recover after childbirth.'],
        ['Hard Massage', self::MASSAGE, 849, 60, '1591343395082-e120087004b4', 'Intense, focused pressure for stubborn knots and severe stiffness.'],
        ['Ventosa w/ Massage', self::MASSAGE, 999, 60, '1598555748505-ccca0d9b9f7b', 'Cupping therapy paired with a relaxing massage to ease muscles and boost circulation.'],
        ['Lymphatic Massage', self::MASSAGE, 999, 60, '1712638932314-e2b185ca0930', 'Light, rhythmic drainage strokes that reduce puffiness and support circulation.'],
        ['Pre-Natal Massage', self::MASSAGE, 899, 60, '1711313532327-2f47602eb6ba', 'Safe, side-lying massage that relieves back and leg strain for expecting mothers.'],
        ['Body Scrub / Massage', self::MASSAGE, 999, 90, '1627435600376-3135aa112b47', 'Exfoliating body scrub followed by a full-body massage for soft, renewed skin.'],
        ['Couple Massage', self::MASSAGE, 999, 60, '1595871151608-bc7abd1caca3', 'Side-by-side massage for two, shared in one private treatment room.'],

        // ── Spa & Facial ─────────────────────────────────────────────────
        ['Hot Stone Massage', self::SPA, 1199, 90, '1600334129128-685c5582fd35', 'Smooth, heated basalt stones and slow strokes warm and loosen tight muscles.'],
        ['Aromatherapy Massage', self::SPA, 899, 60, '1573461160327-b450ce3d8e7f', 'Gentle full-body massage with calming essential oils chosen for your mood.'],
        ['Head, Neck & Shoulder Massage', self::SPA, 499, 30, '1596178060671-7a80dc8059ea', 'Quick, focused relief for desk tension in the scalp, neck and shoulders.'],
        ['Relaxing Face Massage', self::SPA, 499, 30, '1512290923902-8a9f81dc236c', 'Soothing facial massage that relaxes the jaw and brow and leaves skin glowing.'],
        ['Classic Facial', self::SPA, 799, 60, '1616394584738-fc6e612e71b9', 'Cleanse, gentle exfoliation, mask and moisturiser for fresh, balanced skin.'],
        ['Detox Clay Facial', self::SPA, 899, 60, '1570172619644-dfd03ed5d881', 'Purifying clay mask that draws out oil and impurities for clearer-looking skin.'],
        ['Deep Cleansing Facial', self::SPA, 999, 60, '1552693673-1bf958298935', 'Steam, extractions and a clarifying mask to unclog pores and refine skin.'],
        ['Vitamin C Brightening Facial', self::SPA, 999, 60, '1505944270255-72b8c68c6a70', 'Vitamin C serum and mask to brighten dull skin and even out its tone.'],

        // ── Nail Care ────────────────────────────────────────────────────
        ['Manicure', self::NAILS, 299, 30, '1690749138086-7422f71dc159', 'Shaping, cuticle care and your choice of classic polish.'],
        ['Pedicure', self::NAILS, 299, 30, '1664643411326-6c589531be3c', 'Warm soak, scrub, shaping and polish for clean, happy feet.'],
        ['Regular Nails (Mani & Pedi)', self::NAILS, 399, 60, '1693776529070-2cdea397595b', 'Classic manicure and pedicure together in one relaxing visit.'],
        ['Manigel', self::NAILS, 699, 60, '1632345031435-8727f6897d53', 'Gel manicure cured under LED light for a glossy, chip-resistant finish.'],
        ['Pedigel', self::NAILS, 699, 60, '1662132090867-57a37fa1edf8', 'Long-wear gel pedicure that stays fresh and shiny for weeks.'],
        ['Gel Nails (Mani & Pedi)', self::NAILS, 1199, 90, '1612887390768-fb02affea7a6', 'Full gel manicure and pedicure package for hands and feet.'],
        ['ManePedi Foot Spa', self::NAILS, 799, 60, '1519415510236-718bdfcd89c8', 'Manicure, pedicure and a soothing foot spa soak in one session.'],
        ['Nails Extension', self::NAILS, 1499, 120, '1770210257340-dc2b0f44642a', 'Full set of durable extensions shaped for a natural, elegant length.'],
        ['Nails Extension with Design', self::NAILS, 1699, 150, '1754799670410-b282791342c3', 'Extensions finished with custom hand-painted nail art.'],
        ['Nails Extension Package', self::NAILS, 1999, 180, '1777287216954-2b4b22bb6bf2', 'Extensions, custom art and cuticle hydration in one complete set.'],
    ];

    public static function imageUrl(string $photoId, string $crop = 'entropy'): string
    {
        return "https://images.unsplash.com/photo-{$photoId}?auto=format&fit=crop&crop={$crop}&w=800&h=600&q=75";
    }

    /**
     * Rows ready for the `services` table (without timestamps).
     *
     * @return list<array{name:string,category:string,price:float,duration:int,image:string,description:string,status:string}>
     */
    public static function services(): array
    {
        return array_map(static fn (array $i) => [
            'name'        => $i[0],
            'category'    => $i[1],
            'price'       => (float) $i[2],
            'duration'    => $i[3],
            'image'       => self::imageUrl($i[4], $i[6] ?? 'entropy'),
            'description' => $i[5],
            'status'      => 'active',
        ], self::ITEMS);
    }

    /** @return list<string> */
    public static function names(): array
    {
        return array_column(self::ITEMS, 0);
    }
}
