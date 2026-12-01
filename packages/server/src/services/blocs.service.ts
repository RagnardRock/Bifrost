/**
 * Bibliothèque de sections pour le mode dev.
 * - Blocs fournis : packages/server/blocs/<id>.html
 * - Blocs enregistrés par le dev : <SITES_DIR>/_blocs/perso-<id>.html (dans le volume des sites, donc sauvegardés avec eux)
 * Chaque fichier commence par un commentaire JSON : <!-- {"nom": "…", "icone": "…", "description": "…", "categorie": "…"} -->
 * Catégories : voir CATEGORIES (rangement dans la bibliothèque de Rune et du mode dev).
 * Les chemins (src, href) d'un bloc sont écrits depuis la racine du site.
 */
import fs from 'fs/promises'
import { existsSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { nanoid } from 'nanoid'
import { config } from '../config'
import { Errors } from '../utils/errors'
import { slugifier } from './flags.service'

export const CATEGORIES = ['entete', 'contenu', 'images', 'contact', 'pied', 'autres'] as const
export type Categorie = typeof CATEGORIES[number]
export interface Bloc { id: string; nom: string; icone: string; description: string; categorie: Categorie; perso: boolean }

export const dossierBlocsFournis = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../blocs')
export const dossierBlocsPerso = () => path.join(config.sitesDir, '_blocs')
export const feuilleBlocs = () => path.join(dossierBlocsFournis, 'bifrost-blocs.css')

/** Fichiers à copier dans le site avec un bloc fourni (chemin dans le site → fichier source). */
export function fichiersDuBloc(html: string): Record<string, string> {
  const res: Record<string, string> = {}
  if (html.includes('class="bfb')) res['assets/bifrost-blocs.css'] = feuilleBlocs()
  if (html.includes('bifrost-attente.svg')) res['assets/bifrost-attente.svg'] = path.join(dossierBlocsFournis, 'bifrost-attente.svg')
  return res
}

/** Ordre d'affichage des blocs fournis (les autres suivent, par ordre alphabétique). */
const ORDRE = ['entete', 'texte', 'texte-photo', 'cartes', 'galerie', 'equipe', 'logos', 'faq', 'horaires', 'contact']

function lireEntete(contenu: string): { meta: Omit<Bloc, 'id' | 'perso'>; html: string } {
  const m = /^\s*<!--\s*(\{[\s\S]*?\})\s*-->\s*/.exec(contenu)
  let meta: Omit<Bloc, 'id' | 'perso'> = { nom: 'Bloc', icone: '▫️', description: '', categorie: 'autres' }
  if (m) { try { meta = { ...meta, ...JSON.parse(m[1] as string) } } catch { /* entête illisible : valeurs par défaut */ } }
  if (!CATEGORIES.includes(meta.categorie)) meta.categorie = 'autres'
  return { meta, html: m ? contenu.slice(m[0].length).trim() : contenu.trim() }
}

const fichierBloc = (id: string) => {
  if (!/^(perso-)?[a-z0-9-]{1,80}$/.test(id)) throw Errors.badRequest('Bloc inconnu')
  return id.startsWith('perso-') ? path.join(dossierBlocsPerso(), `${id}.html`) : path.join(dossierBlocsFournis, `${id}.html`)
}

export async function lister(): Promise<Bloc[]> {
  const res: Bloc[] = []
  for (const [dossier, perso] of [[dossierBlocsFournis, false], [dossierBlocsPerso(), true]] as const) {
    if (!existsSync(dossier)) continue
    const fichiers = (await fs.readdir(dossier)).filter((f) => f.endsWith('.html'))
    const blocs = await Promise.all(fichiers.map(async (f) => {
      const { meta } = lireEntete(await fs.readFile(path.join(dossier, f), 'utf-8'))
      return { id: f.replace(/\.html$/, ''), perso, ...meta }
    }))
    const rang = (b: Bloc) => { const i = ORDRE.indexOf(b.id); return i < 0 ? ORDRE.length : i }
    res.push(...blocs.sort((a, b) => perso ? a.nom.localeCompare(b.nom, 'fr') : rang(a) - rang(b) || a.id.localeCompare(b.id)))
  }
  return res
}

export async function lire(id: string): Promise<string> {
  try {
    return lireEntete(await fs.readFile(fichierBloc(id), 'utf-8')).html
  } catch {
    throw Errors.notFound('Bloc')
  }
}

const ecrireBloc = (id: string, meta: Omit<Bloc, 'id' | 'perso'>, html: string) =>
  // « --> » dans le JSON fermerait le commentaire
  fs.writeFile(fichierBloc(id), `<!-- ${JSON.stringify(meta).replace(/-->/g, '--\\u003e')} -->\n${html}\n`, 'utf-8')

export async function enregistrer(nom: string, html: string, description = '', categorie: Categorie = 'autres'): Promise<Bloc> {
  const id = `perso-${slugifier(nom).slice(0, 40)}-${nanoid(6).toLowerCase().replace(/[^a-z0-9]/g, 'x')}`
  const meta = { nom: nom.trim().slice(0, 60), icone: '⭐', description: description.trim().slice(0, 160), categorie }
  await fs.mkdir(dossierBlocsPerso(), { recursive: true })
  await ecrireBloc(id, meta, html)
  return { id, perso: true, ...meta }
}

/** Renomme ou range un des blocs du dev (les blocs fournis ne changent pas). */
export async function modifier(id: string, changements: { nom?: string; description?: string; categorie?: Categorie }): Promise<Bloc> {
  if (!id.startsWith('perso-')) throw Errors.badRequest('Les blocs fournis avec Bifrost ne se modifient pas')
  let contenu: string
  try { contenu = await fs.readFile(fichierBloc(id), 'utf-8') } catch { throw Errors.notFound('Bloc') }
  const { meta, html } = lireEntete(contenu)
  if (changements.nom !== undefined) meta.nom = changements.nom.trim().slice(0, 60) || meta.nom
  if (changements.description !== undefined) meta.description = changements.description.trim().slice(0, 160)
  if (changements.categorie !== undefined) meta.categorie = changements.categorie
  await ecrireBloc(id, meta, html)
  return { id, perso: true, ...meta }
}

export async function supprimer(id: string) {
  if (!id.startsWith('perso-')) throw Errors.badRequest('Les blocs fournis avec Bifrost ne se suppriment pas')
  await fs.rm(fichierBloc(id), { force: true })
  return { ok: true }
}
