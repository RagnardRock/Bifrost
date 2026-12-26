import { api } from './api'

export interface Differences { ajoutes: string[]; modifies: string[]; supprimes: string[] }
export interface Changement { cle: string; texte: string }
export interface Publication extends Differences { changements?: Changement[]; id: string; createdAt: string; annulee: boolean; auteur: string | null }
export type RoleSite = 'responsable' | 'redacteur'
export interface EtatEditeur {
  site: { id: string; name: string; url: string; slug: string | null }
  pages: string[]
  rubriques: Rubrique[]
  differences: Differences
  changements: Changement[]
  moi: { role: RoleSite; dev: boolean; id: string | null }
  messagesNonLus: number
}
export type ChampArticle = 'photo' | 'date' | 'resume' | 'texte' | 'auteur' | 'categorie' | 'lien'
export interface Rubrique { nom: string; libelle: string; champs: ChampArticle[] }
export interface NouvelArticle { titre: string; date?: string; texte?: string; photos: string[]; auteur?: string; categorie?: string; lien?: string }
type Pose = { page: string; position: 'avant' | 'apres' | 'dedans'; chemin?: number[]; balises?: string[] }
export interface Reglages { id: string; name: string; url: string; slug: string | null; emailMessages: string | null }
export interface Message { id: string; formulaire: string; champs: { nom: string; libelle: string; valeur: string }[]; email: string | null; lu: boolean; createdAt: string }
export interface Membre {
  id: string; email: string; role: RoleSite; createdAt: string
  /** double authentification active */
  doubleAuth?: boolean
  /** là par l'accès du client (fiche client, tous ses sites) */
  parClient?: boolean
}
export interface Invitation { id: string; email: string; role: RoleSite; expireLe: string }

export interface VariableTheme { fichier: string; nom: string; valeur: string }
export interface ThemeDev { site: VariableTheme[]; bifrost: (VariableTheme & { libelle: string; defaut: string; definie: boolean })[] }
export interface BlocDev { id: string; nom: string; icone: string; description: string; perso: boolean }

const base = (siteId: string) => `/editeur/${siteId}`
const donnees = <T>(p: Promise<any>) => p.then((r) => r.data as T)

export interface CompteReseau { id: string; reseau: string; nom: string; collection: string; mode: 'brouillon' | 'publier'; depuis: string; derniereVerif: string | null; erreur: string | null; expireLe: string }
export interface EtatReseaux { instagram: { configure: boolean; compte: CompteReseau | null }; collections: string[] }

export const editeurService = {
  etat: (siteId: string) => donnees<EtatEditeur>(api.get(base(siteId))),
  ouvrirSession: (siteId: string) => api.post(`${base(siteId)}/session`),
  modifierChamp: (siteId: string, cle: string, valeur: string, page?: string, href?: string) => api.put(`${base(siteId)}/champ`, { cle, valeur, page, href }),
  operationListe: (siteId: string, corps: Record<string, unknown>) => api.post(`${base(siteId)}/liste`, corps),
  envoyerImage: (siteId: string, fichier: File) => {
    const f = new FormData()
    f.append('image', fichier)
    return donnees<{ chemin: string }>(api.post(`${base(siteId)}/image`, f, { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120000 }))
  },
  nouvelElement: (siteId: string, nom: string, corps: NouvelArticle) =>
    donnees<{ page: string }>(api.post(`${base(siteId)}/collection/${encodeURIComponent(nom)}`, corps)),
  publier: (siteId: string) => donnees<{ publication: Publication | null }>(api.post(`${base(siteId)}/publier`)),
  abandonner: (siteId: string) => api.post(`${base(siteId)}/abandonner`),
  publications: (siteId: string) => donnees<Publication[]>(api.get(`${base(siteId)}/publications`)),
  annuler: (siteId: string, id: string) => api.post(`${base(siteId)}/publications/${id}/annuler`),
  equipe: (siteId: string) => donnees<{ membres: Membre[]; invitations: Invitation[] }>(api.get(`${base(siteId)}/equipe`)),
  inviter: (siteId: string, email: string, role: RoleSite) =>
    donnees<{ lien: string; envoye: boolean; ajoute: boolean }>(api.post(`${base(siteId)}/equipe/invitations`, { email, role })),
  annulerInvitation: (siteId: string, id: string) => api.delete(`${base(siteId)}/equipe/invitations/${id}`),
  changerRole: (siteId: string, id: string, role: RoleSite) => api.put(`${base(siteId)}/equipe/membres/${id}`, { role }),
  retirer: (siteId: string, id: string) => api.delete(`${base(siteId)}/equipe/membres/${id}`),
  reseaux: (siteId: string) => donnees<EtatReseaux>(api.get(`${base(siteId)}/reseaux`)),
  connexionInstagram: (siteId: string) => donnees<{ adresse: string }>(api.post(`${base(siteId)}/reseaux/instagram/connexion`)),
  reglerReseau: (siteId: string, id: string, r: { collection?: string; mode?: 'brouillon' | 'publier' }) => donnees<CompteReseau>(api.put(`${base(siteId)}/reseaux/${id}`, r)),
  importerReseau: (siteId: string, id: string, recents?: number) => donnees<{ importes: number; publie: boolean }>(api.post(`${base(siteId)}/reseaux/${id}/importer`, { recents })),
  delierReseau: (siteId: string, id: string) => api.delete(`${base(siteId)}/reseaux/${id}`),
  reglages: (siteId: string) => donnees<Reglages>(api.get(`${base(siteId)}/reglages`)),
  modifierReglages: (siteId: string, r: { nom?: string; emailMessages?: string }) => donnees<Reglages>(api.put(`${base(siteId)}/reglages`, r)),
  messages: (siteId: string) => donnees<Message[]>(api.get(`${base(siteId)}/messages`)),
  marquerLu: (siteId: string, id: string, lu: boolean) => api.put(`${base(siteId)}/messages/${id}`, { lu }),
  supprimerMessage: (siteId: string, id: string) => api.delete(`${base(siteId)}/messages/${id}`),
  /** Mode dev : opération sur n'importe quel élément de la page (compte dev uniquement). */
  dev: (siteId: string, corps: { page: string; chemin: number[]; balises: string[]; operation: Record<string, unknown> }) =>
    donnees<{ chemin: number[] | null }>(api.post(`${base(siteId)}/dev`, corps)),
  blocs: (siteId: string) => donnees<BlocDev[]>(api.get(`${base(siteId)}/blocs`)),
  insererBloc: (siteId: string, corps: { page: string; bloc: string; position: 'avant' | 'apres' | 'dedans'; chemin?: number[]; balises?: string[] }) =>
    donnees<{ chemin: number[] }>(api.post(`${base(siteId)}/blocs/inserer`, corps)),
  enregistrerBloc: (siteId: string, corps: { page: string; chemin: number[]; balises: string[]; nom: string }) =>
    donnees<BlocDev>(api.post(`${base(siteId)}/blocs`, corps)),
  creerRubrique: (siteId: string, corps: Pose & { libelle: string; champs: ChampArticle[]; limite: number | null; pageComplete: boolean }) =>
    donnees<{ chemin: number[]; nom: string; pageListe: string | null }>(api.post(`${base(siteId)}/rubriques`, corps)),
  insererFil: (siteId: string, corps: Pose & { rubriques: string[]; titre: string; limite: number | null }) =>
    donnees<{ chemin: number[] }>(api.post(`${base(siteId)}/fils`, corps)),
  theme: (siteId: string) => donnees<ThemeDev>(api.get(`${base(siteId)}/theme`)),
  enregistrerTheme: (siteId: string, modifs: { fichier: string; nom: string; valeur: string }[]) =>
    donnees<ThemeDev>(api.put(`${base(siteId)}/theme`, { modifs })),
  supprimerBloc: (siteId: string, id: string) => api.delete(`${base(siteId)}/blocs/${encodeURIComponent(id)}`),
  creerPage: (siteId: string, b: { titre: string; chemin?: string; depuis?: string; menu: boolean }) =>
    donnees<{ page: string; menus: number }>(api.post(`${base(siteId)}/pages`, b)),
  renommerPage: (siteId: string, page: string, nouveau: string) =>
    donnees<{ page: string; liens: number }>(api.put(`${base(siteId)}/pages`, { page, nouveau })),
  supprimerPage: (siteId: string, page: string) =>
    donnees<{ liensRestants: string[] }>(api.delete(`${base(siteId)}/pages`, { data: { page } })),
}
