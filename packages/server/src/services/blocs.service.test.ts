import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import fs from 'fs/promises'
import os from 'os'
import path from 'path'
import { config } from '../config'
import * as blocs from './blocs.service'

describe('bibliothèque de blocs : catégories et « Mes blocs »', () => {
  let ancien: string
  let dossier: string
  beforeAll(async () => {
    ancien = config.sitesDir
    dossier = await fs.mkdtemp(path.join(os.tmpdir(), 'bf-blocs-'))
    ;(config as { sitesDir: string }).sitesDir = dossier
  })
  afterAll(async () => {
    ;(config as { sitesDir: string }).sitesDir = ancien
    await fs.rm(dossier, { recursive: true, force: true })
  })

  it('chaque bloc fourni a une catégorie connue', async () => {
    const liste = await blocs.lister()
    expect(liste.length).toBeGreaterThan(5)
    for (const b of liste) expect(blocs.CATEGORIES).toContain(b.categorie)
    expect(liste.find((b) => b.id === 'galerie')?.categorie).toBe('images')
  })

  it('un bloc du dev se range, se renomme, puis se supprime', async () => {
    const b = await blocs.enregistrer('Bandeau --> appel', '<section><h2>Appel</h2></section>', '', 'contenu')
    expect(b.categorie).toBe('contenu')
    const m = await blocs.modifier(b.id, { categorie: 'pied', nom: 'Bandeau' })
    expect(m).toMatchObject({ nom: 'Bandeau', categorie: 'pied' })
    expect(await blocs.lire(b.id)).toBe('<section><h2>Appel</h2></section>')
    expect((await blocs.lister()).find((x) => x.id === b.id)?.categorie).toBe('pied')
    await expect(blocs.modifier('galerie', { categorie: 'pied' })).rejects.toThrow()
    await blocs.supprimer(b.id)
    expect((await blocs.lister()).some((x) => x.id === b.id)).toBe(false)
  })
})
