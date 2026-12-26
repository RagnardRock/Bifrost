/**
 * Lecture et modification des flags Bifrost (data-bf) dans le HTML d'un site statique.
 *
 * Conventions (voir docs/flags.md) :
 * - data-bf="cle"            : un champ (texte, image, lien, texte riche selon la balise / data-bf-type)
 * - data-bf-liste="nom"      : une liste répétable ; chaque élément porte data-bf-element
 * - data-bf-limite="N"       : la liste n'affiche que les N premiers éléments
 * - data-bf-page="nom"       : la page sert de modèle pour les nouveaux éléments de la liste « nom »
 *
 * Ces fonctions sont pures (HTML en entrée, HTML en sortie) pour être faciles à tester.
 */
import * as cheerio from 'cheerio'
import type { CheerioAPI, Cheerio } from 'cheerio'
import type { Element } from 'domhandler'
import path from 'path'
import sanitizeHtml from 'sanitize-html'

export type TypeChamp = 'texte' | 'image' | 'lien' | 'riche' | 'case'

export interface Champ {
  cle: string
  type: TypeChamp
  valeur: string
}

export interface Liste {
  nom: string
  limite: number | null
  elements: Champ[][]
}

export interface AnalysePage {
  champs: Champ[]
  listes: Liste[]
  modele: string | null
}

/** Balises autorisées dans un texte riche saisi par le client. */
const OPTIONS_RICHE: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'strong', 'em', 'b', 'i', 'u', 'a', 'ul', 'ol', 'li', 'h2', 'h3', 'h4', 'blockquote', 'span'],
  allowedAttributes: { a: ['href'], span: ['style'] },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  // tailles proposées par la barre de mise en forme de l'éditeur, rien d'autre
  allowedStyles: { span: { 'font-size': [/^(0\.85|1\.25|1\.6|2)em$/] } },
}

/** Adresse d'un lien saisie par le client : web, e-mail, téléphone, ancre ou page du site. null si refusée. */
export function adresseLien(href: string): string | null {
  const h = href.trim()
  if (!h || h.length > 1000 || /[\s"<>]/.test(h)) return null
  if (/^(https?:\/\/|mailto:|tel:|#)/i.test(h)) return h
  if (/^[a-z][a-z0-9+.-]*:/i.test(h) || h.startsWith('//')) return null // javascript:, data:… refusés
  return h
}

export function nettoyerRiche(html: string): string {
  return sanitizeHtml(html, OPTIONS_RICHE)
}

/** Mise en forme gardée dans un champ texte (« taille humaine, <em>au bord du lac</em> ») : rien d'autre. */
const BALISES_EN_LIGNE = ['em', 'strong', 'b', 'i', 'u', 's', 'br', 'span', 'small', 'mark', 'sup', 'sub']
const OPTIONS_EN_LIGNE: sanitizeHtml.IOptions = { allowedTags: BALISES_EN_LIGNE, allowedAttributes: { span: ['class'], small: ['class'], em: ['class'], strong: ['class'] } }

export function nettoyerEnLigne(html: string): string {
  return sanitizeHtml(html, OPTIONS_EN_LIGNE).replace(/\s+/g, ' ').trim()
}

/** Un champ texte dont le contenu porte une mise en forme (italique, gras…) : on garde ses balises. */
export function misEnForme($el: Cheerio<Element>): boolean {
  const desc = $el.find('*')
  if (!desc.length) return false
  return desc.toArray().every((n) => BALISES_EN_LIGNE.includes(n.tagName.toLowerCase()) && n.attribs['data-bf'] === undefined)
}

export function charger(html: string): CheerioAPI {
  return cheerio.load(html)
}

export function typeDe($el: Cheerio<Element>): TypeChamp {
  const forcé = $el.attr('data-bf-type')
  if (forcé === 'riche' || forcé === 'texte' || forcé === 'image' || forcé === 'lien' || forcé === 'case') return forcé
  const tag = $el.prop('tagName')?.toLowerCase()
  if (tag === 'img') return 'image'
  if (tag === 'a') return 'lien'
  return 'texte'
}

/** Case à cocher : la classe posée quand elle est cochée (data-bf-classe, « coche » par défaut). */
export function classeCase($el: Cheerio<Element>): string {
  const c = ($el.attr('data-bf-classe') || '').trim()
  return /^[A-Za-z_][\w-]{0,60}$/.test(c) ? c : 'coche'
}

/** Champ de saisie (textarea, input texte/nombre/curseur…) : on lit et écrit sa valeur. */
const SAISIES_REFUSEES = /^(checkbox|radio|file|hidden|submit|button|image|reset)$/i
export function estSaisie($el: Cheerio<Element>): boolean {
  const tag = $el.prop('tagName')?.toLowerCase()
  return tag === 'textarea' || (tag === 'input' && !SAISIES_REFUSEES.test($el.attr('type') || 'text'))
}

/** Cible réelle du texte : si l'élément ne contient qu'un lien, on modifie le texte du lien. */
function cibleTexte(_$: CheerioAPI, $el: Cheerio<Element>): Cheerio<Element> {
  const enfants = $el.children()
  if (enfants.length === 1 && enfants.first().is('a') && $el.text().trim() === enfants.first().text().trim()) {
    return enfants.first() as Cheerio<Element>
  }
  return $el
}

/** Un champ texte qui contient d'autres champs (ex. <summary>Titre<small data-bf>…</small></summary>) : on ne touche qu'à son texte propre. */
const contientChamps = ($el: Cheerio<Element>) => $el.find('[data-bf]').length > 0

function textePropre($el: Cheerio<Element>): string {
  return $el.contents().filter((_, n) => n.type === 'text').text().replace(/\s+/g, ' ').trim()
}

function ecrireTextePropre($: CheerioAPI, $el: Cheerio<Element>, valeur: string) {
  const textes = $el.contents().filter((_, n) => n.type === 'text' && !!$(n).text().trim())
  if (!textes.length) { $el.prepend(echapper(valeur)); return }
  textes.each((i, n) => { if (i === 0) (n as unknown as { data: string }).data = valeur; else $(n).remove() })
}
const echapper = (valeur: string) => valeur.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function lireChamp($: CheerioAPI, $el: Cheerio<Element>, dossierPage: string): Champ {
  const type = typeDe($el)
  const cle = $el.attr('data-bf') || ''
  if (type === 'image') return { cle, type, valeur: versRacine($el.attr('src') || '', dossierPage) }
  if (type === 'case') return { cle, type, valeur: $el.hasClass(classeCase($el)) ? '1' : '0' }
  if (type === 'riche') return { cle, type, valeur: ($el.html() || '').trim() }
  if (estSaisie($el)) return { cle, type, valeur: $el.is('textarea') ? $el.text() : $el.attr('value') ?? '' }
  if (contientChamps($el)) return { cle, type, valeur: textePropre($el) }
  if (misEnForme($el)) return { cle, type, valeur: nettoyerEnLigne($el.html() || '') }
  return { cle, type, valeur: cibleTexte($, $el).text().replace(/\s+/g, ' ').trim() }
}

/** Les éléments [data-bf] qui appartiennent directement à $racine (pas à une liste imbriquée). */
function champsDirects($: CheerioAPI, $racine: Cheerio<Element>, dansListe: boolean): Cheerio<Element> {
  const tous = $racine.find('[data-bf]').add($racine.filter('[data-bf]'))
  return tous.filter((_, el) => {
    const $el = $(el)
    // un champ riche contient parfois d'autres choses : on ne descend pas dedans
    if ($el.parents('[data-bf-type="riche"]').filter((_, p) => $racine.is(p) || (!!$racine[0] && $.contains($racine[0], p))).length) return false
    const liste = $el.closest('[data-bf-element]')
    if (!dansListe) return liste.length === 0
    return liste[0] === $racine[0]
  }) as Cheerio<Element>
}

export function analyser(html: string, cheminPage = 'index.html'): AnalysePage {
  const $ = charger(html)
  const dossier = path.posix.dirname(cheminPage)
  const vus = new Set<string>()
  const champs: Champ[] = []
  champsDirects($, $.root().children() as Cheerio<Element>, false).each((_, el) => {
    const c = lireChamp($, $(el) as Cheerio<Element>, dossier)
    if (!vus.has(c.cle)) { vus.add(c.cle); champs.push(c) }
  })
  const listes: Liste[] = []
  $('[data-bf-liste]').each((_, l) => {
    const $l = $(l)
    if ($l.parents('[data-bf-type="riche"]').length) return
    const elements: Champ[][] = []
    $l.find('[data-bf-element]').filter((_, e) => $(e).closest('[data-bf-liste]')[0] === l).each((_, e) => {
      const $e = $(e) as Cheerio<Element>
      const cs: Champ[] = []
      champsDirects($, $e, true).each((_, c) => { cs.push(lireChamp($, $(c) as Cheerio<Element>, dossier)) })
      elements.push(cs)
    })
    const lim = parseInt($l.attr('data-bf-limite') || '', 10)
    listes.push({ nom: $l.attr('data-bf-liste') || '', limite: Number.isFinite(lim) ? lim : null, elements })
  })
  return { champs, listes, modele: $('[data-bf-page]').first().attr('data-bf-page') || null }
}

// ---------- chemins ----------

/** Chemin relatif à la page -> chemin depuis la racine du site. Les URL absolues restent telles quelles. */
export function versRacine(url: string, dossierPage: string): string {
  if (!url || /^([a-z]+:|\/\/|#|\/)/i.test(url)) return url
  return path.posix.normalize(path.posix.join(dossierPage, url))
}

/** Chemin depuis la racine du site -> chemin relatif à la page. */
export function depuisRacine(url: string, dossierPage: string): string {
  if (!url || /^([a-z]+:|\/\/|#|\/)/i.test(url)) return url
  const r = path.posix.relative(dossierPage === '.' ? '' : dossierPage, url)
  return r || '.'
}

function reecrireUrls($: CheerioAPI, $el: Cheerio<Element>, de: string, vers: string) {
  if (de === vers) return
  $el.find('[src],[href]').add($el.filter('[src],[href]')).each((_, n) => {
    for (const attr of ['src', 'href']) {
      const v = $(n).attr(attr)
      if (v) $(n).attr(attr, depuisRacine(versRacine(v, de), vers))
    }
  })
}

// ---------- écriture ----------

function ecrireChamp($: CheerioAPI, $el: Cheerio<Element>, valeur: string, dossierPage: string, href?: string) {
  const type = typeDe($el)
  if (type === 'case') { $el.toggleClass(classeCase($el), valeur === '1'); return }
  if (href !== undefined && type !== 'image' && type !== 'riche') {
    // adresse du lien choisie par le client ; une page du site est donnée depuis la racine
    const $a = $el.is('a') ? $el : cibleTexte($, $el)
    const adresse = adresseLien(href)
    if ($a.is('a') && adresse) $a.attr('href', /^(https?:|mailto:|tel:|#)/i.test(adresse) ? adresse : depuisRacine(adresse, dossierPage))
  }
  if (type === 'image') { $el.attr('src', depuisRacine(valeur, dossierPage)); return }
  if (type === 'riche') { $el.html(nettoyerRiche(valeur)); return }
  if (estSaisie($el)) { if ($el.is('textarea')) $el.text(valeur); else $el.attr('value', valeur); return }
  if (contientChamps($el)) { ecrireTextePropre($, $el, valeur); return }
  if (misEnForme($el)) { $el.html(nettoyerEnLigne(valeur)); return }
  const cible = cibleTexte($, $el)
  cible.text(valeur)
  if (cible.is('time')) { const iso = dateIso(undefined, valeur); if (iso) cible.attr('datetime', iso) } // le tri des fils suit la date écrite
  if (cible.is('a[href]')) suivreLien(cible, valeur)
}

/** Lien d'appel ou d'e-mail : l'adresse du lien suit le numéro ou l'adresse saisis. */
export function suivreLien($a: Cheerio<Element>, valeur: string) {
  const href = $a.attr('href') || ''
  if (/^tel:/i.test(href)) {
    const nouveau = lienTelephone(valeur, href)
    if (nouveau) $a.attr('href', nouveau)
  } else if (/^mailto:/i.test(href)) {
    const email = valeur.trim()
    if (/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/i.test(email)) $a.attr('href', `mailto:${email}${href.includes('?') ? href.slice(href.indexOf('?')) : ''}`)
  }
}

/** « 04 71 00 41 87 » -> tel:+33471004187 si l'ancien lien était au format international français, sinon tel:0471004187. */
export function lienTelephone(valeur: string, ancien = ''): string | null {
  const brut = valeur.replace(/[\s.\-()\/]/g, '')
  if (!/^\+?\d{3,15}$/.test(brut)) return null
  if (/^0\d{9}$/.test(brut) && /^tel:\+33/i.test(ancien)) return `tel:+33${brut.slice(1)}`
  return `tel:${brut}`
}

/**
 * Portée d'un champ hors liste :
 * - site : le même champ sur toutes les pages (coordonnées, pied de page…), sauf dans les articles ;
 * - article : le champ d'une page d'article (data-bf-page), propre à cette page.
 */
export type Portee = 'site' | 'article'
const dansArticle = ($: CheerioAPI, el: Element) => $(el).closest('[data-bf-page]').length > 0

/** Le champ « cle » de cette page est-il celui d'un article (dans data-bf-page) ? */
export function champDArticle(html: string, cle: string): boolean {
  const $ = charger(html)
  return champsDirects($, $.root().children() as Cheerio<Element>, false)
    .filter((_, el) => $(el).attr('data-bf') === cle && dansArticle($, el)).length > 0
}

/** Modifie un champ hors liste. Renvoie le HTML et le nombre d'éléments touchés. */
export function modifierChamp(html: string, cheminPage: string, cle: string, valeur: string, portee: Portee = 'site', href?: string): { html: string; touches: number } {
  const $ = charger(html)
  const dossier = path.posix.dirname(cheminPage)
  let touches = 0
  const anciens = new Map<string, string>()
  champsDirects($, $.root().children() as Cheerio<Element>, false)
    .filter((_, el) => $(el).attr('data-bf') === cle && dansArticle($, el) === (portee === 'article'))
    .each((_, el) => {
      const cible = cibleTexte($, $(el) as Cheerio<Element>)
      const avant = cible.is('a[href]') ? cible.attr('href') || '' : ''
      ecrireChamp($, $(el) as Cheerio<Element>, valeur, dossier, href)
      const apres = cible.attr('href') || ''
      if (avant && apres !== avant && /^(tel|mailto):/i.test(avant)) anciens.set(avant, apres)
      touches++
    })
  // Les autres liens vers le même numéro ou la même adresse (bouton « Appeler »…) suivent aussi
  for (const [avant, apres] of anciens) $('a[href]').filter((_, a) => $(a).attr('href') === avant).attr('href', apres)
  return { html: $.html(), touches }
}

function elementsDe($: CheerioAPI, $l: Cheerio<Element>): Cheerio<Element> {
  return $l.find('[data-bf-element]').filter((_, e) => $(e).closest('[data-bf-liste]')[0] === $l[0]) as Cheerio<Element>
}

function listesNommees($: CheerioAPI, nom: string): Cheerio<Element> {
  return $(`[data-bf-liste="${nom.replace(/"/g, '')}"]`).filter((_, l) => !$(l).parents('[data-bf-type="riche"]').length) as Cheerio<Element>
}

export type OperationListe =
  | { op: 'modifier'; index: number; cle: string; valeur: string; href?: string }
  | { op: 'ajouter' }
  | { op: 'supprimer'; index: number }
  | { op: 'deplacer'; index: number; vers: number }
  | { op: 'dupliquer'; index: number }

/** Applique une opération à toutes les listes « nom » de la page. */
export function operationListe(html: string, cheminPage: string, nom: string, o: OperationListe): { html: string; touches: number } {
  const $ = charger(html)
  const dossier = path.posix.dirname(cheminPage)
  let touches = 0
  listesNommees($, nom).each((_, l) => {
    const els = elementsDe($, $(l) as Cheerio<Element>)
    if (o.op === 'ajouter') {
      // liste vidée : on repart du dernier élément supprimé (gardé dans data-bf-gabarit)
      const gabarit = $(l).attr('data-bf-gabarit')
      if (els.length) { els.last().after($.html(els.last())); touches++; return }
      if (!gabarit) return
      const $n = $(gabarit) as Cheerio<Element>
      reecrireUrls($, $n, '.', dossier)
      $(l).append($n)
      touches++
      return
    }
    const $e = els.eq(o.index)
    if (!$e.length) return
    touches++
    if (o.op === 'modifier') {
      champsDirects($, $e, true).filter((_, c) => $(c).attr('data-bf') === o.cle)
        .each((_, c) => ecrireChamp($, $(c) as Cheerio<Element>, o.valeur, dossier, o.href))
    } else if (o.op === 'supprimer') {
      // dernier élément : on garde son modèle sur la liste, pour pouvoir en ajouter un plus tard
      if (els.length === 1 && !$(l).attr('data-bf-gabarit')) {
        const $g = $($.html($e)) as Cheerio<Element>
        reecrireUrls($, $g, dossier, '.') // gabarit écrit depuis la racine du site
        $(l).attr('data-bf-gabarit', $.html($g).replace(/ data-bf-element=""/g, ' data-bf-element'))
      }
      $e.remove()
    } else if (o.op === 'dupliquer') {
      $e.after($.html($e))
    } else if (o.op === 'deplacer') {
      const cible = Math.max(0, Math.min(els.length - 1, o.vers))
      if (cible === o.index) return
      const copie = $.html($e)
      $e.remove()
      const reste = elementsDe($, $(l) as Cheerio<Element>)
      if (cible >= reste.length) reste.last().after(copie)
      else reste.eq(cible).before(copie)
    }
  })
  return { html: $.html(), touches }
}

/** Renvoie le HTML de chaque élément d'une liste (chemins ramenés à la racine du site). */
export function elementsListe(html: string, cheminPage: string, nom: string): string[] {
  const $ = charger(html)
  const dossier = path.posix.dirname(cheminPage)
  const toutes = listesNommees($, nom)
  let $l = toutes.filter((_, l) => !$(l).attr('data-bf-limite')).first() as Cheerio<Element>
  if (!$l.length) $l = toutes.first() as Cheerio<Element>
  if (!$l.length) return []
  return elementsDe($, $l).toArray().map((e) => {
    const $c = $($.html(e)) as Cheerio<Element>
    reecrireUrls($, $c, dossier, '.')
    return $.html($c)
  })
}

/**
 * Rend une liste limitée cohérente avec la liste complète : les N premiers éléments
 * de `complets` (HTML à la racine) remplacent les éléments actuels.
 */
export function synchroniserListeLimitee(html: string, cheminPage: string, nom: string, complets: string[]): string {
  const $ = charger(html)
  const dossier = path.posix.dirname(cheminPage)
  listesNommees($, nom).each((_, l) => {
    const $l = $(l) as Cheerio<Element>
    const lim = parseInt($l.attr('data-bf-limite') || '', 10)
    if (!Number.isFinite(lim)) return
    const actuels = elementsDe($, $l)
    const ancre = actuels.first()
    const nouveaux = complets.slice(0, lim).map((h) => {
      const $n = $(h) as Cheerio<Element>
      reecrireUrls($, $n, '.', dossier)
      return $.html($n)
    }).join('\n')
    if (ancre.length) { ancre.before(nouveaux); actuels.remove() } else $l.append(nouveaux)
  })
  return $.html()
}

export interface NouvelElement {
  titre: string
  date?: string
  texte?: string
  photos: string[]
  auteur?: string
  categorie?: string
  /** lien externe (https), sur la page de l'article */
  lien?: string
  page: string
  /** lien vers l'original (post Instagram…), ajouté sous le texte de la page, pas dans le résumé */
  source?: { url: string; libelle: string }
}

const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
export function dateFr(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso)
  if (!m) return iso
  return `${parseInt(m[3] || '0', 10)} ${MOIS[parseInt(m[2] || '1', 10) - 1]} ${m[1]}`
}

/** Ajoute un élément en tête de chaque liste « nom » de la page, en copiant le premier élément existant. */
export function ajouterEnTete(html: string, cheminPage: string, nom: string, n: NouvelElement): { html: string; touches: number } {
  const $ = charger(html)
  const dossier = path.posix.dirname(cheminPage)
  let touches = 0
  listesNommees($, nom).each((_, l) => {
    const $l = $(l) as Cheerio<Element>
    const premier = elementsDe($, $l).first()
    // liste posée par Bifrost : on part toujours de son gabarit (une carte sans photo n'ôte pas la photo des suivantes)
    const gabarit = $l.attr('data-bf-gabarit')
    if (!premier.length && !gabarit) return
    const $n = $(gabarit ?? $.html(premier)) as Cheerio<Element>
    if (gabarit) reecrireUrls($, $n, '.', dossier) // le gabarit est écrit depuis la racine du site
    remplirElement($, $n, n, dossier)
    if (gabarit && !n.photos[0]) $n.find('img[data-bf="photo"]').remove()
    if (premier.length) premier.before($n); else $l.prepend($n)
    touches++
    const lim = parseInt($l.attr('data-bf-limite') || '', 10)
    if (Number.isFinite(lim)) elementsDe($, $l).slice(lim).remove()
  })
  return { html: $.html(), touches }
}

function remplirElement($: CheerioAPI, $e: Cheerio<Element>, n: NouvelElement, dossier: string) {
  champsDirects($, $e, true).each((_, c) => {
    const $c = $(c) as Cheerio<Element>
    const cle = $c.attr('data-bf')
    if (cle === 'titre') ecrireChamp($, $c, n.titre, dossier)
    else if (cle === 'date') { ecrireChamp($, $c, n.date ? dateFr(n.date) : '', dossier); if (n.date) $c.attr('datetime', n.date) }
    else if (cle === 'photo' && n.photos[0]) ecrireChamp($, $c, n.photos[0], dossier)
    else if (cle === 'resume' || cle === 'texte') ecrireChamp($, $c, resumer(n.texte || ''), dossier)
    else if (cle === 'auteur' || cle === 'categorie') ecrireChamp($, $c, n[cle] || '', dossier)
  })
  const lien = $e.find('a[href]').first()
  if (lien.length) lien.attr('href', depuisRacine(n.page, dossier))
}

const MOIS_NUM: Record<string, number> = { janvier: 1, fevrier: 2, février: 2, mars: 3, avril: 4, mai: 5, juin: 6, juillet: 7, aout: 8, août: 8, septembre: 9, octobre: 10, novembre: 11, decembre: 12, décembre: 12 }
/** Date ISO : datetime, sinon « 3 mars 2026 » ou « 03/03/2026 ». */
export function dateIso(datetime: string | undefined, texte: string): string | null {
  if (datetime && /^\d{4}-\d{2}-\d{2}/.test(datetime)) return datetime.slice(0, 10)
  const t = texte.toLowerCase().trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t
  let m = /(\d{1,2})(?:er)?\s+([a-zéû]+)\s+(\d{4})/.exec(t)
  if (m && MOIS_NUM[m[2] as string]) return `${m[3]}-${String(MOIS_NUM[m[2] as string]).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`
  m = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(t)
  if (m) return `${m[3]}-${(m[2] as string).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`
  return null
}

/** Résumé d'un texte riche : 160 caractères de texte brut. */
export function resumer(html: string): string {
  const t = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim()
  return t.length > 160 ? t.slice(0, 159).replace(/\s+\S*$/, '') + '…' : t
}

/** Crée le HTML d'une nouvelle page à partir d'une page modèle (data-bf-page). */
export function pageDepuisModele(modeleHtml: string, n: NouvelElement): string {
  const $ = charger(modeleHtml)
  const dossier = path.posix.dirname(n.page)
  const $t = $('title')
  if ($t.length) $t.text($t.text().replace(/^[^|]*/, `${n.titre} `))
  $('meta[name="description"]').attr('content', `${n.titre}`)
  $('meta[name="robots"][data-bf-modele]').remove() // la page modèle d'une rubrique n'est pas indexée, ses articles oui
  const $page = $('[data-bf-page]').first()
  for (const cle of ['auteur', 'categorie'] as const) {
    const $c = $page.find(`[data-bf="${cle}"]`).first() as Cheerio<Element>
    if ($c.length) ecrireChamp($, $c, n[cle] || '', dossier)
  }
  const $lien = $page.find('a[data-bf="lien"]').first()
  if ($lien.length) {
    if (n.lien && /^https?:\/\//i.test(n.lien)) $lien.attr('href', n.lien)
    else $lien.closest('.bfb-article-lien').length ? $lien.closest('.bfb-article-lien').remove() : $lien.remove()
  }
  const $titre = $page.find('[data-bf="titre"]').first() as Cheerio<Element>
  if ($titre.length) ecrireChamp($, $titre, n.titre, dossier)
  const $date = $page.find('[data-bf="date"]').first() as Cheerio<Element>
  if ($date.length) {
    if (n.date) { $date.text(dateFr(n.date)); $date.attr('datetime', n.date) } else $date.text('')
  }
  const $texte = $page.find('[data-bf="texte"]').first()
  if ($texte.length) {
    $texte.html(nettoyerRiche(n.texte || ''))
    if (n.source && /^https:\/\//.test(n.source.url)) $texte.append($('<p></p>').append($('<a target="_blank" rel="noopener"></a>').attr('href', n.source.url).text(n.source.libelle)))
  }
  $page.find('[data-bf-liste="photos"]').each((_, l) => {
    const $l = $(l) as Cheerio<Element>
    const els = elementsDe($, $l)
    const gabarit = els.first()
    if (!gabarit.length) return
    const photos = n.photos.length ? n.photos : []
    const html = photos.map((p) => {
      const $f = $($.html(gabarit)) as Cheerio<Element>
      $f.find('img').attr('src', depuisRacine(p, dossier))
      return $.html($f)
    }).join('')
    els.remove()
    $l.append(html)
  })
  // liens « plus récente / plus ancienne » du modèle : sans objet pour une page neuve
  $page.find('.actions').empty()
  return $.html()
}

export function slugifier(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'page'
}

// ---------- comparaison (pour résumer les modifications au client) ----------

export interface ChampModifie { cle: string; type: TypeChamp; avant: string; apres: string }
export interface ListeModifiee { nom: string; complete: boolean; avant: number; apres: number }

/** Champs et listes qui diffèrent entre deux versions d'une même page. */
export function comparer(avant: AnalysePage, apres: AnalysePage): { champs: ChampModifie[]; listes: ListeModifiee[] } {
  const champs: ChampModifie[] = []
  const anciens = new Map(avant.champs.map((c) => [c.cle, c]))
  for (const c of apres.champs) {
    const a = anciens.get(c.cle)
    if (a && a.valeur !== c.valeur) champs.push({ cle: c.cle, type: c.type, avant: a.valeur, apres: c.valeur })
  }
  const listes: ListeModifiee[] = []
  const anciennes = new Map(avant.listes.map((l) => [l.nom, l]))
  for (const l of apres.listes) {
    const a = anciennes.get(l.nom)
    if (a && JSON.stringify(a.elements) !== JSON.stringify(l.elements)) {
      listes.push({ nom: l.nom, complete: l.limite === null, avant: a.elements.length, apres: l.elements.length })
    }
  }
  return { champs, listes }
}
