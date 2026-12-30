export type StatutEquipe = 'inscrite' | 'enrolee' | 'engagee' | 'retiree';

export interface Equipe {
  id: string;
  nom: string;
  capitaineUserId: string;
  /** Pseudo affiché du Capitaine, saisi à l'inscription. Absent pour les équipes seedées (fallback front sur capitaineUserId). */
  capitainePseudo?: string;
  /** Adresse mail du Capitaine, normalisée en minuscules. Absente pour les équipes seedées. */
  capitaineEmail?: string;
  nbJoueursApprox: number;
  nbFemininesEnvisage: number;
  commentaire?: string;
  statut: StatutEquipe;
  /** Renseigné lors de l'enrôlement (jour J). */
  nbFemininesReel?: number;
  /** Renseigné lors de l'enrôlement, réordonnable par glisser-déposer. */
  ordreArrivee?: number;
  /** ISO 8601 */
  dateInscription: string;
  /** ISO 8601 */
  dateEnrolement?: string;
}

/**
 * Vrai si l'équipe s'est présentée le jour J, donc prise en compte dans le
 * classement et l'appariement. Une retardataire enrôlée après le calcul du
 * Tour n°1 (`enrolee`) participe ; une équipe seulement `inscrite` non.
 */
export function participeAuTournoi(equipe: Equipe): boolean {
  return equipe.statut === 'enrolee' || equipe.statut === 'engagee';
}
