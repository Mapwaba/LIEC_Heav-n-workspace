import fs from 'fs';
import path from 'path';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';

export const AUTHORITATIVE_CONTRACT_TEMPLATE_VERSION = 'v2026-actualisee';
export const AUTHORITATIVE_CONTRACT_TEMPLATE_NAME = 'LIEC_Contrat_Engagement_Version_Actualisee_Model';

export interface ParentContractPdfInput {
  contractRef: string;
  studentFullName: string;
  parentFullName: string;
  parentRelation: string;
  issueDate: string; // DD/MM/YYYY — LIEC dispatch/issue date
  assetsDir?: string;
}

const OFFICIAL_FOOTER_LINES = [
  'LIEC - Lyon International Education Consulting',
  'Bld du 30 Juin, arrêt Sabena / Réf Centre Elite, C/ Gombe,',
  'Bâtiment AIHOM meubles de maison, 4e niveau ; V/ Kinshasa',
  'VAT number: FR39131632598 | SIREN: 131632598 | SIRET: 13163259800010',
];

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/\u2019|\u2018/g, "'")
    .replace(/\u201C|\u201D/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .replace(/\u202F/g, ' ');
}

function wrapText(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const safe = sanitizeWinAnsi(text);
  const words = safe.split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let current = words[0];
  for (let i = 1; i < words.length; i++) {
    const candidate = `${current} ${words[i]}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
      current = candidate;
    } else {
      lines.push(current);
      current = words[i];
    }
  }
  lines.push(current);
  return lines;
}

type DocBlock =
  | { kind: 'article'; text: string }
  | { kind: 'subheading'; text: string }
  | { kind: 'subheading_dark'; text: string }
  | { kind: 'bold_line'; text: string }
  | { kind: 'para'; text: string };

function buildMasterDocumentBlocks(input: ParentContractPdfInput): DocBlock[] {
  const student = input.studentFullName;
  const parent = input.parentFullName;
  const relation = input.parentRelation;

  return [
    { kind: 'bold_line', text: 'ENTRE LES SOUSSIGNÉS :' },
    {
      kind: 'para',
      text: "Lyon International Education Consulting (LIEC), structure spécialisée dans le conseil, l'accompagnement et la formation des étudiants africains souhaitant poursuivre leurs études à l'étranger, ainsi que dans la fourniture de services connexes liés à l'orientation, à la préparation et à l'accompagnement des projets d'études internationaux.",
    },
    {
      kind: 'para',
      text: 'LIEC exerce ses activités sous le nom commercial LIEC - Lyon International Education Consulting. La structure est officiellement enregistrée en France sous le numéro SIREN 131 632 598 et le numéro SIRET 131 632 598 00010. Son adresse de correspondance et bureau opérationnel en République démocratique du Congo est : Bld du 30 Juin, arrêt Sabena / Réf Centre Elite, C/ Gombe, Bâtiment AIHOM meubles de maison, 4e niveau ; V/ Kinshasa. Sa date de création est le 19 octobre 2026.',
    },
    {
      kind: 'para',
      text: "Pour les besoins du présent contrat, LIEC est représentée par M. Barthelemy MAPWABA NTORO, agissant en qualité de Directeur Général, dûment habilité à agir au nom et pour le compte de la structure dans le cadre de ses activités et des engagements contractuels qu'elle souscrit.",
    },
    {
      kind: 'para',
      text: "LIEC intervient dans le cadre de ses activités de conseil, de formation et d'accompagnement, conformément à son objet social et aux dispositions légales et réglementaires applicables en France. Ci-après dénommée « LIEC », « le Prestataire » ou « la Structure » ;",
    },
    { kind: 'para', text: 'Et' },
    {
      kind: 'bold_line',
      text: `M./Mme ${parent} agissant en qualité de ${relation} de l'étudiant :`,
    },
    { kind: 'bold_line', text: `Nom et prénom de l'étudiant : ${student}` },
    { kind: 'para', text: 'Ci-après dénommé(e) « le Client ».' },
    {
      kind: 'para',
      text: "Lorsque le signataire agit en qualité de parent ou de tuteur légal de l'étudiant, il est entendu qu'il intervient au présent contrat en qualité de représentant de l'étudiant pour les besoins de son projet d'études et de son accompagnement administratif, conformément à sa qualité et aux pouvoirs dont il dispose.",
    },

    // ARTICLE 1
    { kind: 'article', text: 'ARTICLE 1 - OBJET DU CONTRAT' },
    {
      kind: 'para',
      text: `Le présent contrat a pour objet de définir les conditions et modalités selon lesquelles Lyon International Education Consulting (LIEC) accompagne le Client dans le cadre du projet d'études de l'étudiant ${student} notamment pour les démarches administratives, académiques et préparatoires liées à son orientation et à son projet d'études en France.`,
    },
    {
      kind: 'para',
      text: "L'accompagnement peut notamment comprendre, selon les prestations souscrites par le Client : l'orientation académique et l'analyse du projet d'études ; la préparation du dossier de candidature ; l'inscription au programme France Prépa ; la préparation aux entretiens et éventuels concours d'admission ; l'accompagnement dans les démarches auprès des établissements partenaires ; l'accompagnement dans la constitution et le suivi du dossier Campus France ; l'orientation et la préparation aux différentes étapes de la procédure de visa étudiant ; la coordination avec les différents partenaires intervenant dans le projet d'études du Client ; ainsi que toute autre prestation expressément prévue dans le présent contrat ou dans ses annexes.",
    },
    {
      kind: 'para',
      text: "LIEC agit exclusivement en qualité de prestataire d'accompagnement et d'intermédiaire.",
    },
    {
      kind: 'para',
      text: "LIEC ne représente ni France Prépa, ni les établissements d'enseignement, ni Campus France, ni les autorités consulaires françaises, ni Yimmiline, ni TrustAVI, ni aucun autre organisme ou partenaire intervenant dans la procédure.",
    },
    {
      kind: 'para',
      text: 'En conséquence, les décisions relevant de ces organismes demeurent de leur compétence exclusive.',
    },

    // ARTICLE 2
    { kind: 'article', text: 'ARTICLE 2 - CADRE JURIDIQUE ET CONTRACTUEL DE LIEC' },
    {
      kind: 'para',
      text: "Pour l'exécution du présent contrat, Lyon International Education Consulting (LIEC) intervient en son nom propre, sous le nom commercial LIEC - Lyon International Education Consulting.",
    },
    {
      kind: 'para',
      text: 'LIEC est enregistrée en France sous le numéro SIREN 131 632 598 et le numéro SIRET 131 632 598 00010. Son adresse de correspondance et bureau opérationnel en République démocratique du Congo est : Bld du 30 Juin, arrêt Sabena / Réf Centre Elite, C/ Gombe, Bâtiment AIHOM meubles de maison, 4e niveau ; V/ Kinshasa. Sa date de création est le 19 octobre 2026.',
    },
    {
      kind: 'para',
      text: 'Dans le cadre du présent contrat, LIEC est représentée par M. Barthelemy MAPWABA NTORO, agissant en qualité de Directeur Général, dûment habilité à la représenter et à souscrire, en son nom, les engagements contractuels relevant de ses attributions.',
    },
    {
      kind: 'para',
      text: "LIEC assume directement les obligations qui lui incombent au titre du présent contrat, conformément aux stipulations convenues avec le Client et aux dispositions légales et réglementaires applicables en France. Aucune société tierce n'intervient au titre d'un groupement ou d'un mécanisme de couverture juridique pour l'exécution du présent contrat.",
    },

    // ARTICLE 3
    { kind: 'article', text: "ARTICLE 3 - FRAIS D'INSCRIPTION, MODALITÉS ET COORDONNÉES DE PAIEMENT" },
    {
      kind: 'para',
      text: "Le Client reconnaît que les sommes versées à LIEC - France Prépa au titre du présent contrat correspondent aux frais d'inscription, de préparation, d'accompagnement et de suivi prévus dans le cadre du parcours d'accompagnement.",
    },
    {
      kind: 'para',
      text: "Le montant des frais d'inscription et d'accompagnement est fixé à :",
    },
    {
      kind: 'bold_line',
      text: '2 800 € TTC (deux mille huit cents euros toutes taxes comprises).',
    },
    {
      kind: 'para',
      text: "Ces frais couvrent exclusivement les prestations relevant du périmètre d'intervention de LIEC - France Prépa, telles que définies dans le présent contrat.",
    },
    {
      kind: 'para',
      text: "Sauf disposition expresse contraire, les frais d'accompagnement de LIEC ne comprennent pas les sommes directement dues aux établissements d'enseignement, à Campus France, aux autorités consulaires françaises, aux prestataires de logement, à Yimmiline, TrustAVI, ou à tout autre organisme ou partenaire tiers.",
    },

    { kind: 'subheading_dark', text: '3.1 MODALITÉS DE DÉPÔT DES FONDS' },
    {
      kind: 'para',
      text: "Afin d'assurer la traçabilité, la sécurité et le suivi des paiements liés au parcours d'accompagnement LIEC - France Prépa, l'ensemble des sommes devant être versées dans le cadre du présent parcours, à l'exception des frais de procédure Campus France et des frais de visa, devra être déposé ou transféré exclusivement sur le compte bancaire indiqué ci-dessous, sauf instruction écrite contraire de LIEC.",
    },
    { kind: 'bold_line', text: 'Coordonnées bancaires pour les dépôts :' },
    { kind: 'para', text: 'Banque : RAWBANK Congo' },
    { kind: 'para', text: 'IBAN / N° de compte : CD48 0510 0251 0101 2624 0200 116' },
    { kind: 'para', text: 'BIC / SWIFT : RAWBCDKI' },
    { kind: 'bold_line', text: 'Titulaire du compte : MAPWABA NTORO Barthelemy' },
    { kind: 'para', text: `Libellé obligatoire : LIEC Accompagnement - "${student}"` },
    {
      kind: 'para',
      text: "Le Client s'engage à utiliser ce libellé lors de tout dépôt ou transfert afin de permettre l'identification et l'imputation correcte du paiement au dossier de l'étudiant concerné.",
    },
    {
      kind: 'para',
      text: "Après chaque dépôt ou transfert, le Client s'engage à transmettre à LIEC une preuve du paiement permettant d'en vérifier la réalisation.",
    },
    {
      kind: 'para',
      text: 'La preuve de paiement peut être transmise par : courrier électronique (e-mail) ; photographie ou scan du bordereau de dépôt ; WhatsApp ; ou tout autre moyen de transmission expressément accepté par LIEC.',
    },
    {
      kind: 'para',
      text: "Le paiement ne sera considéré comme effectivement reçu par LIEC qu'après vérification de la réception effective des fonds sur le compte indiqué.",
    },

    { kind: 'subheading_dark', text: '3.2 PAIEMENTS EFFECTUÉS POUR LE COMPTE DE PARTENAIRES' },
    {
      kind: 'para',
      text: "Lorsque les fonds sont destinés au règlement de prestations ou de sommes dues à des partenaires intervenant dans le parcours de l'étudiant, notamment : l'acompte ou une partie des frais de scolarité auprès de l'établissement concerné ; les frais relatifs à la procédure d'Autorisation de Virement Irrévocable (AVI) auprès de Yimmiline ou TrustAVI ; les frais liés à la réservation d'un logement en France ; ou toute autre prestation d'un partenaire expressément identifiée dans le parcours, les sommes correspondantes sont collectées et traitées conformément aux modalités prévues au présent contrat et aux conditions applicables du partenaire concerné.",
    },

    { kind: 'subheading_dark', text: '3.3 FRAIS DE TRANSFERT ET TAUX DE CHANGE' },
    {
      kind: 'para',
      text: "Lorsque le règlement d'une prestation nécessite un transfert de fonds vers un établissement ou un partenaire situé à l'étranger, notamment pour le paiement de l'acompte scolaire, des prestations de TrustAVI ou Yimmiline ou des frais de réservation de logement, les éventuels frais de transfert bancaire, frais de change, commissions d'intermédiaires et autres frais liés à l'opération sont à la charge du Client.",
    },
    {
      kind: 'para',
      text: "Lorsque le montant doit être converti d'une devise à une autre, le montant effectivement exigible pourra être déterminé sur la base du taux de change applicable au moment de l'opération, conformément au taux pratiqué sur le marché et, le cas échéant, par l'établissement financier ou le prestataire de paiement intervenant dans la transaction.",
    },
    {
      kind: 'para',
      text: "En conséquence, le montant en monnaie locale nécessaire au règlement d'une somme libellée en euros ou dans une autre devise peut varier en fonction du taux de change applicable au jour du paiement.",
    },
    {
      kind: 'para',
      text: "Le Client reconnaît et accepte que les variations de change et les frais liés aux transferts internationaux puissent entraîner une différence entre le montant initialement estimé et le montant effectivement nécessaire au règlement de la prestation concernée.",
    },

    { kind: 'subheading_dark', text: '3.4 FRAIS CAMPUS FRANCE ET VISA' },
    {
      kind: 'para',
      text: 'Les frais de procédure Campus France et les frais de visa auprès des autorités consulaires françaises constituent des frais distincts des sommes versées à LIEC.',
    },
    {
      kind: 'para',
      text: 'Ces frais ne sont pas destinés à être déposés sur le compte bancaire indiqué au présent article, sauf instruction expresse contraire.',
    },
    {
      kind: 'para',
      text: 'Ils sont réglés directement selon les modalités, moyens de paiement et procédures officiellement applicables auprès des organismes ou autorités concernés.',
    },
    {
      kind: 'para',
      text: 'LIEC peut toutefois accompagner le Client dans la préparation et le suivi de ces démarches, sans être responsable des conditions de paiement, des tarifs ou des décisions prises par les organismes concernés.',
    },

    { kind: 'subheading_dark', text: "3.5 MANDAT D'ENCAISSEMENT, RÉCEPTION DES FONDS ET TRAÇABILITÉ DES PAIEMENTS" },
    { kind: 'subheading', text: "3.5.1 - Désignation du mandataire d'encaissement" },
    {
      kind: 'para',
      text: "Dans le cadre de l'exécution du présent contrat et compte tenu de la structure juridique actuelle de Lyon International Education Consulting (LIEC), le Client reconnaît et accepte que les sommes dues au titre du parcours d'accompagnement LIEC - France Prépa puissent être encaissées, pour le compte et dans le cadre des activités de LIEC, par M. Barthelemy MAPWABA NTORO, agissant en qualité de Directeur Général de LIEC et de personne habilitée à assurer la gestion administrative et financière des activités de la Structure.",
    },
    {
      kind: 'para',
      text: "À ce titre, les coordonnées bancaires communiquées à l'article 3 du présent contrat correspondent à un compte bancaire dont M. Barthelemy MAPWABA NTORO est le titulaire, utilisé pour la réception et la gestion des fonds liés aux prestations d'accompagnement LIEC - France Prépa, dans le cadre de l'organisation actuelle des activités de LIEC.",
    },
    {
      kind: 'para',
      text: 'Le Client reconnaît expressément que le versement effectué sur ce compte, conformément aux coordonnées et au libellé prévus au présent contrat, constitue un paiement effectué au titre du présent contrat, sous réserve de la réception effective des fonds et de leur identification.',
    },

    { kind: 'subheading', text: '3.5.2 - Affectation et traçabilité des fonds' },
    {
      kind: 'para',
      text: "Les fonds reçus dans le cadre du présent contrat sont destinés exclusivement au règlement des prestations, frais et opérations liés au parcours d'accompagnement de l'étudiant concerné.",
    },
    {
      kind: 'para',
      text: "Chaque paiement doit pouvoir être identifié et rattaché au dossier de l'étudiant au moyen : du nom et prénom de l'étudiant ; du montant versé ; de la date du paiement ; du justificatif de dépôt ou de transfert ; et, lorsque cela est applicable, de la nature de la prestation concernée.",
    },
    {
      kind: 'para',
      text: "Le Client s'engage à conserver les justificatifs de paiement transmis dans le cadre du présent contrat.",
    },
    {
      kind: 'para',
      text: "LIEC s'engage, pour sa part, à assurer un suivi administratif des sommes reçues et de leur affectation dans le cadre du parcours d'accompagnement.",
    },

    // ARTICLE 4
    { kind: 'article', text: "ARTICLE 4 - CARACTÈRE DES FRAIS D'ACCOMPAGNEMENT ET CONDITIONS DE REMBOURSEMENT" },
    {
      kind: 'para',
      text: "Les frais d'inscription et d'accompagnement versés à LIEC rémunèrent les prestations prévues au présent contrat, notamment les prestations d'orientation, de préparation, de conseil, de suivi administratif et de coordination.",
    },
    {
      kind: 'para',
      text: "Les sommes correspondant aux prestations effectivement réalisées ou déjà engagées demeurent acquises à LIEC, sous réserve des dispositions légales impératives applicables ainsi que des droits légaux de rétractation et de remboursement dont bénéficie le Client.",
    },
    {
      kind: 'para',
      text: "En cas d'annulation, de désistement ou d'interruption du projet d'études, les conséquences financières sont déterminées en tenant compte des prestations déjà réalisées, des prestations effectivement engagées et non récupérables, des éventuelles prestations restant à exécuter et des droits impératifs du Client en matière de rétractation, de remboursement et de protection des consommateurs, notamment dans les circonstances suivantes : (1) un refus d'admission par un établissement d'enseignement ; (2) un refus de visa étudiant ; (3) un abandon du projet d'études ; (4) un désistement du Client ou de l'étudiant ; (5) une absence du Client ou de l'étudiant à un rendez-vous ou à un entretien programmé ; (6) la non-fourniture des documents requis pour le traitement du dossier ; (7) la transmission d'informations ou de documents inexacts, incomplets ou falsifiés ; (8) toute circonstance indépendante de la volonté de LIEC.",
    },
    {
      kind: 'para',
      text: "Ces circonstances ne constituent pas, à elles seules, un manquement de LIEC lorsque celle-ci a correctement exécuté ses obligations contractuelles.",
    },
    {
      kind: 'para',
      text: "La présente disposition ne saurait être interprétée comme une renonciation aux droits légaux impératifs reconnus au Client par la législation applicable en matière de rétractation, de remboursement et de protection des consommateurs.",
    },

    // ARTICLE 5
    { kind: 'article', text: 'ARTICLE 5 - ACOMPTE ET FRAIS ACADÉMIQUES' },
    {
      kind: 'para',
      text: "Les sommes versées au titre des frais de scolarité, acomptes ou frais d'inscription auprès d'un établissement d'enseignement sont distinctes des frais d'accompagnement de LIEC.",
    },
    {
      kind: 'para',
      text: "Ces sommes sont régies par les conditions contractuelles et les politiques d'annulation et de remboursement de l'établissement bénéficiaire qui reçoit les fonds.",
    },
    {
      kind: 'para',
      text: "En cas de refus de visa, d'annulation, de désistement ou de toute autre circonstance susceptible d'ouvrir un droit à une demande de remboursement, la demande est traitée conformément aux conditions, procédures, modalités et délais applicables de l'établissement concerné.",
    },
    {
      kind: 'para',
      text: "Lorsque LIEC intervient en qualité d'intermédiaire dans le paiement ou le transfert de ces sommes, son rôle se limite au suivi administratif, à la transmission des justificatifs disponibles et à l'assistance dans la démarche correspondante.",
    },
    {
      kind: 'para',
      text: "LIEC ne garantit pas le remboursement d'une somme que l'établissement bénéficiaire est en droit de refuser de restituer en application de ses conditions contractuelles applicables.",
    },
    {
      kind: 'para',
      text: "LIEC demeure toutefois responsable de ses propres fautes ou manquements dans l'exécution de ses obligations contractuelles.",
    },

    // ARTICLE 6
    { kind: 'article', text: 'ARTICLE 6 - FRAIS DE LOGEMENT' },
    {
      kind: 'para',
      text: "Lorsque le Client sollicite l'accompagnement de LIEC pour la réservation d'un logement en France, les sommes correspondantes sont destinées au prestataire ou partenaire chargé de la réservation.",
    },
    {
      kind: 'para',
      text: "Les conditions d'annulation, de modification et de remboursement sont celles communiquées par le prestataire concerné avant la réservation.",
    },
    {
      kind: 'para',
      text: "LIEC s'engage à communiquer au Client les conditions applicables dont elle dispose et à transmettre, le cas échéant, les demandes d'annulation ou de remboursement au prestataire.",
    },
    {
      kind: 'para',
      text: 'Les sommes effectivement retenues par le prestataire conformément à ses conditions applicables ne peuvent être considérées comme des sommes encaissées par LIEC pour son propre compte.',
    },
    {
      kind: 'para',
      text: 'La responsabilité de LIEC demeure engagée dans les limites prévues par la législation applicable, notamment en cas de faute dans la transmission, le traitement ou le suivi de la réservation.',
    },

    // ARTICLE 7
    { kind: 'article', text: 'ARTICLE 7 - AUTORISATION DE VIREMENT IRRÉVOCABLE (AVI)' },
    {
      kind: 'para',
      text: "Lorsque le projet d'études de l'étudiant nécessite la mise en place d'une Autorisation de Virement Irrévocable (AVI), les sommes correspondantes sont versées auprès de Yimmiline ou TrustAVI, conformément aux conditions générales et procédures applicables de cette société.",
    },
    {
      kind: 'para',
      text: 'Le Client reconnaît que les prestations fournies par Yimmiline ou TrustAVI sont régies par les conditions contractuelles propres à cette société.',
    },
    {
      kind: 'para',
      text: "En conséquence, les conditions relatives à la constitution du dossier, à l'acceptation, au traitement, aux éventuelles retenues et aux remboursements sont déterminées par Yimmiline ou TrustAVI.",
    },
    {
      kind: 'para',
      text: "LIEC intervient uniquement en qualité d'intermédiaire et d'accompagnateur administratif et ne peut être tenue responsable des décisions, délais, conditions ou modalités appliqués par Yimmiline ou TrustAVI.",
    },

    // ARTICLE 8
    { kind: 'article', text: "ARTICLE 8 - GARANTIE FINANCIÈRE RELATIVE À L'AVI ET OBLIGATION DE REMBOURSEMENT" },
    {
      kind: 'para',
      text: "Dans le cadre de certaines procédures d'Autorisation de Virement Irrévocable (AVI), LIEC peut être amenée, lorsque les conditions convenues avec son partenaire financier l'exigent, à fournir une garantie financière au bénéfice de l'étudiant.",
    },
    {
      kind: 'para',
      text: 'Lorsque cette garantie est requise, le Client reconnaît que LIEC peut mettre en place les instruments de garantie nécessaires, dans les limites et selon les conditions préalablement communiquées au Client.',
    },
    {
      kind: 'para',
      text: "Le montant cumulé des instruments de garantie pourra atteindre un plafond maximal de 10 536 € (dix mille cinq cent trente-six euros) par étudiant, uniquement lorsque cette garantie est effectivement exigée par le partenaire concerné.",
    },
    { kind: 'subheading', text: '8.1 - Conditions de mise en jeu de la garantie' },
    {
      kind: 'para',
      text: "La garantie ne pourra être exécutée que dans les conditions prévues par les engagements applicables auprès du partenaire financier. LIEC devra pouvoir justifier de l'existence de la garantie effectivement mise en place, de l'obligation financière concernée, du manquement ou de la défaillance ayant entraîné sa mise en jeu, des sommes effectivement réclamées ou prélevées par le partenaire et des justificatifs relatifs aux sommes effectivement supportées par LIEC.",
    },
    { kind: 'subheading', text: '8.2 - Obligation de remboursement' },
    {
      kind: 'para',
      text: "Lorsque LIEC a effectivement supporté une dépense résultant directement d'un manquement imputable au Client ou à l'étudiant, le Client pourra être tenu de rembourser les sommes effectivement avancées par LIEC, dans la limite de ses obligations contractuelles et du plafond de garantie applicable.",
    },
    {
      kind: 'para',
      text: "Cette obligation ne couvre pas les sommes résultant d'une erreur imputable à LIEC, d'une faute d'un tiers ou d'un événement qui ne peut raisonnablement être imputé au Client ou à l'étudiant.",
    },
    { kind: 'subheading', text: '8.3 - Notification et procédure de remboursement' },
    {
      kind: 'para',
      text: "Avant toute demande de remboursement, LIEC adresse au Client une notification écrite précisant les faits à l'origine de la demande, le montant réclamé et son mode de calcul, les justificatifs disponibles et les modalités de règlement.",
    },
    {
      kind: 'para',
      text: "Sauf accord écrit différent entre les Parties ou disposition légale impérative, le Client dispose d'un délai de trente (30) jours calendaires à compter de la réception de cette notification pour régler les sommes dûment justifiées ou présenter ses observations motivées.",
    },
    { kind: 'subheading', text: "8.4 - Limitation de l'engagement" },
    {
      kind: 'para',
      text: "Le remboursement ne pourra en aucun cas excéder les sommes effectivement supportées par LIEC au titre de la garantie concernée, dûment justifiées, et légalement récupérables auprès du Client.",
    },
    {
      kind: 'para',
      text: 'Le présent article ne saurait avoir pour effet de supprimer les droits impératifs reconnus au Client par la législation applicable.',
    },

    // ARTICLE 9
    { kind: 'article', text: 'ARTICLE 9 - ADMISSION DANS UN ÉTABLISSEMENT' },
    {
      kind: 'para',
      text: 'LIEC accompagne le Client dans la préparation et le suivi de ses candidatures auprès des établissements identifiés dans le cadre de son projet.',
    },
    {
      kind: 'para',
      text: "Toutefois, LIEC ne garantit pas l'admission de l'étudiant dans un établissement déterminé.",
    },
    {
      kind: 'para',
      text: "Les décisions d'admission, de refus, de classement ou d'inscription définitive relèvent exclusivement de la compétence des établissements concernés.",
    },

    // ARTICLE 10
    { kind: 'article', text: 'ARTICLE 10 - CAMPUS FRANCE ET PROCÉDURES ADMINISTRATIVES' },
    {
      kind: 'para',
      text: "LIEC peut accompagner le Client dans la préparation et la constitution des dossiers nécessaires aux procédures administratives liées au projet d'études, notamment le dossier Campus France lorsque celui-ci est requis.",
    },
    {
      kind: 'para',
      text: "LIEC ne représente pas Campus France et ne peut garantir l'acceptation, la validation ou l'issue favorable d'une procédure relevant de cet organisme.",
    },
    {
      kind: 'para',
      text: "Le Client demeure responsable de l'exactitude, de l'authenticité et de la conformité des informations et documents communiqués.",
    },

    // ARTICLE 11
    { kind: 'article', text: 'ARTICLE 11 - VISA ÉTUDIANT' },
    {
      kind: 'para',
      text: "Le Client reconnaît expressément que la délivrance d'un visa relève exclusivement de la compétence des autorités consulaires françaises.",
    },
    {
      kind: 'para',
      text: "LIEC ne garantit en aucun cas l'obtention du visa, quelle que soit la qualité du dossier constitué ou l'accompagnement fourni.",
    },
    {
      kind: 'para',
      text: "Un refus de visa ne saurait, à lui seul, engager la responsabilité de LIEC lorsque celui-ci résulte d'une décision relevant des autorités compétentes.",
    },
    {
      kind: 'para',
      text: "Les frais d'accompagnement déjà engagés demeurent soumis aux dispositions de l'article 4 du présent contrat.",
    },

    // ARTICLE 12
    { kind: 'article', text: 'ARTICLE 12 - OBLIGATIONS DE LIEC' },
    { kind: 'para', text: "Dans le cadre de sa mission, LIEC s'engage à :" },
    {
      kind: 'para',
      text: "fournir au Client un accompagnement conforme aux prestations prévues au contrat ; communiquer au Client les informations nécessaires à la progression de son dossier ; assurer, dans la mesure de son périmètre d'intervention, le suivi des différentes étapes du projet ; informer le Client des documents et informations nécessaires à la constitution de son dossier ; préserver la confidentialité des informations communiquées par le Client, conformément au présent contrat.",
    },
    {
      kind: 'para',
      text: "LIEC est tenue d'une obligation de moyens et non d'une obligation de résultat.",
    },

    // ARTICLE 13
    { kind: 'article', text: 'ARTICLE 13 - OBLIGATIONS DU CLIENT' },
    {
      kind: 'para',
      text: "Le Client s'engage à : fournir des informations exactes, sincères, complètes et à jour ; remettre les documents nécessaires dans les délais communiqués ; fournir exclusivement des documents authentiques et vérifiables ; répondre aux demandes de LIEC dans les délais nécessaires au traitement du dossier ; se présenter aux rendez-vous, entretiens, formations ou séances de préparation prévus ; informer immédiatement LIEC de tout changement susceptible d'affecter son dossier ; respecter les conditions et règlements des établissements, administrations et partenaires concernés ; s'acquitter dans les délais de l'ensemble des frais qui lui incombent.",
    },
    {
      kind: 'para',
      text: "Le Client demeure personnellement responsable de l'authenticité des documents et informations transmis à LIEC.",
    },
    {
      kind: 'para',
      text: "Toute conséquence résultant d'une information fausse, incomplète, dissimulée ou falsifiée fournie par le Client ou l'étudiant relève de leur responsabilité.",
    },

    // ARTICLE 14
    { kind: 'article', text: 'ARTICLE 14 - LIMITATION DE RESPONSABILITÉ' },
    {
      kind: 'para',
      text: "LIEC ne pourra être tenue responsable des décisions, retards, refus, annulations ou dysfonctionnements imputables à des tiers, notamment : France Prépa ; les établissements d'enseignement ; Campus France ; les autorités consulaires françaises ; Yimmiline ; TrustAVI ; les prestataires de logement ; les administrations françaises ou étrangères ; ou tout autre partenaire intervenant dans le projet.",
    },
    {
      kind: 'para',
      text: "LIEC ne pourra également être tenue responsable des conséquences résultant d'informations erronées, incomplètes ou falsifiées fournies par le Client ou l'étudiant.",
    },

    // ARTICLE 15
    { kind: 'article', text: 'ARTICLE 15 - FORCE MAJEURE' },
    {
      kind: 'para',
      text: "Aucune Partie ne pourra être tenue responsable d'un retard ou d'une inexécution résultant d'un événement de force majeure ou d'un événement indépendant de sa volonté empêchant raisonnablement l'exécution de ses obligations.",
    },
    {
      kind: 'para',
      text: 'Peuvent notamment être considérés comme tels, sous réserve des conditions prévues par le droit applicable, les catastrophes naturelles, conflits, troubles civils, grèves générales, pandémies, interruptions majeures des services administratifs ou tout autre événement imprévisible et irrésistible.',
    },

    // ARTICLE 16
    { kind: 'article', text: 'ARTICLE 16 - CONFIDENTIALITÉ ET PROTECTION DES DONNÉES À CARACTÈRE PERSONNEL' },
    {
      kind: 'para',
      text: "Dans le cadre de l'exécution du présent contrat, LIEC collecte et traite certaines données à caractère personnel relatives au Client et à l'étudiant, notamment leurs données d'identification, coordonnées, informations académiques, documents administratifs et informations nécessaires au suivi du projet d'études.",
    },
    {
      kind: 'para',
      text: "Ces données sont traitées aux fins de la gestion administrative et contractuelle du dossier, de l'orientation et de l'accompagnement du projet d'études, de la préparation et du suivi des candidatures, de la coordination avec les établissements et partenaires concernés, de la gestion des paiements et obligations comptables, ainsi que de la défense des droits et intérêts légitimes de LIEC dans les limites autorisées par la législation applicable.",
    },
    {
      kind: 'para',
      text: "LIEC s'engage à limiter la collecte et l'utilisation des données aux informations nécessaires aux finalités poursuivies et à prendre des mesures techniques et organisationnelles appropriées afin d'en préserver la confidentialité et la sécurité.",
    },
    { kind: 'subheading', text: '16.1 - Transmission des données' },
    {
      kind: 'para',
      text: "Lorsque cela est nécessaire à l'exécution du projet d'études, les données strictement nécessaires peuvent être communiquées aux établissements d'enseignement, administrations, autorités compétentes, partenaires financiers, prestataires de logement et autres intervenants concernés.",
    },
    {
      kind: 'para',
      text: "Lorsque ces transmissions impliquent un transfert de données hors de l'Espace économique européen, LIEC veille à mettre en œuvre les garanties et mécanismes de transfert requis par la législation applicable.",
    },
    { kind: 'subheading', text: '16.2 - Durée de conservation' },
    {
      kind: 'para',
      text: "Les données sont conservées pendant la durée nécessaire à la réalisation des finalités pour lesquelles elles ont été collectées. À la clôture du dossier, les données administratives courantes sont supprimées ou anonymisées lorsqu'elles ne sont plus nécessaires ; les contrats et justificatifs utiles à la défense des droits des Parties peuvent être conservés en archivage intermédiaire pendant la durée légalement nécessaire ; les documents comptables sont conservés pendant la durée imposée par les obligations légales applicables, notamment dix (10) ans lorsque cette durée est requise.",
    },
    {
      kind: 'para',
      text: "Les données ne sont pas conservées indéfiniment et font l'objet d'un tri à l'issue de leur durée d'utilisation courante.",
    },
    { kind: 'subheading', text: '16.3 - Droits des personnes concernées' },
    {
      kind: 'para',
      text: "Conformément à la réglementation applicable en matière de protection des données, les personnes concernées peuvent, selon les conditions prévues par la loi, exercer leurs droits d'accès, de rectification, d'effacement, de limitation du traitement, d'opposition et, lorsque cela est applicable, de portabilité.",
    },
    {
      kind: 'para',
      text: "Toute demande relative aux données personnelles peut être adressée à LIEC à l'adresse suivante : contacts@liecconsulting.com. Les personnes concernées disposent également du droit d'introduire une réclamation auprès de l'autorité de contrôle compétente.",
    },

    // ARTICLE 17
    { kind: 'article', text: 'ARTICLE 17 - DURÉE ET FIN DU CONTRAT' },
    {
      kind: 'para',
      text: 'Le présent contrat prend effet à compter de sa date de signature par les Parties.',
    },
    {
      kind: 'para',
      text: "Il demeure applicable pendant toute la durée nécessaire à l'exécution des prestations prévues au contrat, sauf résiliation anticipée conformément aux dispositions ci-après.",
    },
    {
      kind: 'para',
      text: "En cas d'abandon volontaire du projet par le Client ou l'étudiant, les frais déjà engagés ou acquis au titre des prestations réalisées demeurent dus conformément au présent contrat.",
    },

    // ARTICLE 18
    { kind: 'article', text: 'ARTICLE 18 - MODIFICATION DU CONTRAT' },
    {
      kind: 'para',
      text: "Toute modification du présent contrat devra faire l'objet d'un écrit accepté et signé par les Parties.",
    },
    {
      kind: 'para',
      text: "Les éventuelles prestations supplémentaires non prévues dans le présent contrat pourront faire l'objet d'un avenant ou d'un accord écrit distinct précisant leur nature et leur coût.",
    },

    // ARTICLE 19
    { kind: 'article', text: 'ARTICLE 19 - DROIT APPLICABLE ET RÈGLEMENT DES LITIGES' },
    {
      kind: 'para',
      text: 'Le présent contrat est régi par le droit de la République Démocratique du Congo, sous réserve des dispositions impératives qui pourraient être applicables à certaines prestations ou relations avec des partenaires étrangers.',
    },
    {
      kind: 'para',
      text: "En cas de différend relatif à l'interprétation ou à l'exécution du présent contrat, les Parties s'engagent à rechercher préalablement une solution amiable.",
    },
    {
      kind: 'para',
      text: 'À défaut de règlement amiable dans un délai raisonnable, le différend pourra être soumis aux juridictions compétentes de Kinshasa, conformément aux règles de compétence applicables.',
    },

    // ARTICLE 20
    { kind: 'article', text: 'ARTICLE 20 - ACCEPTATION DU CONTRAT' },
    {
      kind: 'para',
      text: "Le Client déclare avoir pris connaissance de l'intégralité du présent contrat, de ses annexes éventuelles et des conditions financières qui y sont prévues.",
    },
    {
      kind: 'para',
      text: "Il reconnaît avoir reçu les explications nécessaires concernant la nature des prestations, les limites de l'intervention de LIEC, les conditions financières ainsi que les risques liés aux décisions relevant des établissements, administrations et partenaires tiers.",
    },
    {
      kind: 'para',
      text: 'Le Client déclare accepter librement et sans réserve les dispositions du présent contrat.',
    },
    {
      kind: 'para',
      text: 'Le présent contrat entre en vigueur à compter de sa signature par les Parties.',
    },
  ];
}

export async function generateParentContractPdf(input: ParentContractPdfInput): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`CONTRAT D'ENGAGEMENT ET D'ACCOMPAGNEMENT AUX ÉTUDES EN FRANCE - ${input.studentFullName}`);
  pdfDoc.setAuthor('LIEC - Lyon International Education Consulting');
  pdfDoc.setSubject(`Contrat d'engagement parent/tuteur (${input.contractRef})`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const assetsDir = input.assetsDir || path.join(process.cwd(), 'public', 'contracts');
  const logoPath = path.join(assetsDir, 'liec-logo.jpg');
  const sigPath = path.join(assetsDir, 'liec-dg-signature.png');
  const stampPath = path.join(assetsDir, 'liec-stamp.png');

  const logoImg: PDFImage | null = fs.existsSync(logoPath)
    ? await pdfDoc.embedJpg(fs.readFileSync(logoPath))
    : null;
  const sigImg: PDFImage | null = fs.existsSync(sigPath)
    ? await pdfDoc.embedPng(fs.readFileSync(sigPath))
    : null;
  const stampImg: PDFImage | null = fs.existsSync(stampPath)
    ? await pdfDoc.embedPng(fs.readFileSync(stampPath))
    : null;

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 52;
  const maxWidth = pageWidth - marginX * 2;
  const footerTopY = 76;

  const brandGreen = rgb(0.08, 0.42, 0.32);
  const textDark = rgb(0.1, 0.12, 0.15);
  const textMuted = rgb(0.32, 0.35, 0.4);
  const borderGreen = rgb(0.08, 0.42, 0.32);

  const createNewPage = (): { page: PDFPage; startY: number } => {
    const p = pdfDoc.addPage([pageWidth, pageHeight]);
    let y = pageHeight - 24;
    if (logoImg) {
      const logoH = 74;
      const logoW = (logoImg.width / logoImg.height) * logoH;
      p.drawImage(logoImg, {
        x: (pageWidth - logoW) / 2,
        y: y - logoH,
        width: logoW,
        height: logoH,
      });
      y -= logoH + 18;
    } else {
      y -= 30;
    }
    return { page: p, startY: y };
  };

  let { page, startY: cursorY } = createNewPage();

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < footerTopY + 14) {
      const next = createNewPage();
      page = next.page;
      cursorY = next.startY;
    }
  };

  // --- DOCUMENT TITLE (PAGE 1) ---
  const titleLine1 = sanitizeWinAnsi("CONTRAT D'ENGAGEMENT ET D'ACCOMPAGNEMENT AUX");
  const titleLine2 = sanitizeWinAnsi('ÉTUDES EN FRANCE');
  const t1W = fontBold.widthOfTextAtSize(titleLine1, 13.5);
  const t2W = fontBold.widthOfTextAtSize(titleLine2, 13.5);
  page.drawText(titleLine1, {
    x: (pageWidth - t1W) / 2,
    y: cursorY,
    size: 13.5,
    font: fontBold,
    color: brandGreen,
  });
  cursorY -= 18;
  page.drawText(titleLine2, {
    x: (pageWidth - t2W) / 2,
    y: cursorY,
    size: 13.5,
    font: fontBold,
    color: brandGreen,
  });
  cursorY -= 22;

  // --- VERBATIM BODY (PREAMBLE + ARTICLES 1 TO 20) WITH KEEP-WITH-NEXT HEADING PROTECTION ---
  const blocks = buildMasterDocumentBlocks(input);

  const isHeadingBlock = (b: DocBlock) =>
    b.kind === 'article' || b.kind === 'subheading' || b.kind === 'subheading_dark';

  const measureBlockHeight = (b: DocBlock, capParaLines?: number): number => {
    if (b.kind === 'article') {
      const lines = wrapText(b.text, fontBold, 10.5, maxWidth);
      return 6 + lines.length * 14 + 3;
    }
    if (b.kind === 'subheading') {
      const lines = wrapText(b.text, fontBold, 9.8, maxWidth);
      return 4 + lines.length * 13.5 + 2;
    }
    if (b.kind === 'subheading_dark') {
      const lines = wrapText(b.text, fontBold, 9.5, maxWidth);
      return 4 + lines.length * 13.5 + 2;
    }
    if (b.kind === 'bold_line') {
      const lines = wrapText(b.text, fontBold, 9.5, maxWidth);
      const count = capParaLines ? Math.min(lines.length, capParaLines) : lines.length;
      return count * 13.2 + 4;
    }
    const lines = wrapText(b.text, fontRegular, 9.5, maxWidth);
    const count = capParaLines ? Math.min(lines.length, capParaLines) : lines.length;
    return count * 13.2 + 5;
  };

  for (let idx = 0; idx < blocks.length; idx++) {
    const block = blocks[idx];

    // Keep-with-next: never leave an article or subheading orphaned at the bottom of a page
    if (isHeadingBlock(block)) {
      let keepHeight = measureBlockHeight(block);
      let lookAhead = idx + 1;
      while (lookAhead < blocks.length && isHeadingBlock(blocks[lookAhead])) {
        keepHeight += measureBlockHeight(blocks[lookAhead]);
        lookAhead++;
      }
      if (lookAhead < blocks.length) {
        keepHeight += measureBlockHeight(blocks[lookAhead]);
      }
      ensureSpace(keepHeight);
    }

    if (block.kind === 'article') {
      const lines = wrapText(block.text, fontBold, 10.5, maxWidth);
      cursorY -= 6;
      for (const line of lines) {
        page.drawText(line, { x: marginX, y: cursorY, size: 10.5, font: fontBold, color: brandGreen });
        cursorY -= 14;
      }
      cursorY -= 3;
    } else if (block.kind === 'subheading') {
      const lines = wrapText(block.text, fontBold, 9.8, maxWidth);
      cursorY -= 4;
      for (const line of lines) {
        page.drawText(line, { x: marginX, y: cursorY, size: 9.8, font: fontBold, color: brandGreen });
        cursorY -= 13.5;
      }
      cursorY -= 2;
    } else if (block.kind === 'subheading_dark') {
      const lines = wrapText(block.text, fontBold, 9.5, maxWidth);
      cursorY -= 4;
      for (const line of lines) {
        page.drawText(line, { x: marginX, y: cursorY, size: 9.5, font: fontBold, color: textDark });
        cursorY -= 13.5;
      }
      cursorY -= 2;
    } else if (block.kind === 'bold_line') {
      const lines = wrapText(block.text, fontBold, 9.5, maxWidth);
      ensureSpace(lines.length * 13.2 + 6);
      for (const line of lines) {
        page.drawText(line, { x: marginX, y: cursorY, size: 9.5, font: fontBold, color: textDark });
        cursorY -= 13.2;
      }
      cursorY -= 4;
    } else {
      const lines = wrapText(block.text, fontRegular, 9.5, maxWidth);
      ensureSpace(lines.length * 13.2 + 6);
      for (const line of lines) {
        page.drawText(line, { x: marginX, y: cursorY, size: 9.5, font: fontRegular, color: textDark });
        cursorY -= 13.2;
      }
      cursorY -= 5;
    }
  }

  // --- SIGNATURE ET ACCEPTATION DU CLIENT (EXACT MASTER STRUCTURE) ---
  ensureSpace(270);
  cursorY -= 8;
  page.drawText(sanitizeWinAnsi('SIGNATURE ET ACCEPTATION DU CLIENT'), {
    x: marginX,
    y: cursorY,
    size: 10.5,
    font: fontBold,
    color: brandGreen,
  });
  cursorY -= 18;

  // LIEC Block (with DG signature + Official Circular Stamp)
  const liecBlockTopY = cursorY;
  page.drawText(sanitizeWinAnsi('Pour LIEC - Le Prestataire'), {
    x: marginX,
    y: cursorY,
    size: 10,
    font: fontBold,
    color: brandGreen,
  });
  cursorY -= 15;
  page.drawText(sanitizeWinAnsi('M. Barthelemy MAPWABA NTORO - Directeur Général'), {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: textDark,
  });
  cursorY -= 16;
  page.drawText(sanitizeWinAnsi(`Date d'émission du contrat : ${input.issueDate}`), {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: textDark,
  });

  if (sigImg) {
    const sigW = 125;
    const sigH = Math.min((sigImg.height / sigImg.width) * sigW, 52);
    page.drawImage(sigImg, {
      x: marginX + 4,
      y: cursorY - sigH - 6,
      width: sigW,
      height: sigH,
    });
  }

  if (stampImg) {
    const stampSize = 94;
    page.drawImage(stampImg, {
      x: marginX + 265,
      y: liecBlockTopY - stampSize + 10,
      width: stampSize,
      height: stampSize,
    });
  }

  cursorY -= 72;

  // Parent / Legal Tutor Block (SOLE CLIENT SIGNATORY — NO STUDENT SIGNATURE)
  ensureSpace(145);
  page.drawText(sanitizeWinAnsi('POUR LE CLIENT - PARENT / TUTEUR LÉGAL'), {
    x: marginX,
    y: cursorY,
    size: 10,
    font: fontBold,
    color: brandGreen,
  });
  cursorY -= 16;
  page.drawText(sanitizeWinAnsi(`Nom et prénom : ${input.parentFullName}`), {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: textDark,
  });
  cursorY -= 16;
  page.drawText(sanitizeWinAnsi(`Qualité : ${input.parentRelation}`), {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: textDark,
  });
  cursorY -= 16;
  page.drawText(sanitizeWinAnsi(`Nom et prénom de l'étudiant : ${input.studentFullName}`), {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: textDark,
  });
  cursorY -= 16;
  page.drawText(sanitizeWinAnsi('Mention manuscrite : « Lu et approuvé, Bon pour accord »'), {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: textDark,
  });
  cursorY -= 20;
  page.drawText(sanitizeWinAnsi('SIGNATURE DU PARENT / TUTEUR - SEULE SIGNATURE REQUISE'), {
    x: marginX,
    y: cursorY,
    size: 10,
    font: fontBold,
    color: brandGreen,
  });
  cursorY -= 18;
  page.drawText(sanitizeWinAnsi('Date de signature du parent :'), {
    x: marginX,
    y: cursorY,
    size: 9.5,
    font: fontRegular,
    color: textDark,
  });
  cursorY -= 18;
  page.drawText(
    sanitizeWinAnsi(
      'Le présent contrat entre en vigueur conformément à ses stipulations et à la législation applicable.'
    ),
    {
      x: marginX,
      y: cursorY,
      size: 9.5,
      font: fontRegular,
      color: textDark,
    }
  );

  // --- OFFICIAL LIEC FOOTER + PAGE NUMBER ON EVERY PAGE ---
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: marginX, y: footerTopY },
      end: { x: pageWidth - marginX, y: footerTopY },
      thickness: 0.7,
      color: borderGreen,
    });

    let fy = footerTopY - 11;
    OFFICIAL_FOOTER_LINES.forEach((line) => {
      const safe = sanitizeWinAnsi(line);
      const w = fontRegular.widthOfTextAtSize(safe, 7.3);
      p.drawText(safe, {
        x: (pageWidth - w) / 2,
        y: fy,
        size: 7.3,
        font: fontRegular,
        color: textMuted,
      });
      fy -= 9.5;
    });

    const contactLine = sanitizeWinAnsi('contacts@liecconsulting.com • liecconsulting.com');
    const cW = fontRegular.widthOfTextAtSize(contactLine, 7.3);
    p.drawText(contactLine, {
      x: (pageWidth - cW) / 2,
      y: fy - 2,
      size: 7.3,
      font: fontRegular,
      color: textMuted,
    });

    const pageLabel = `Page ${idx + 1} / ${totalPages}`;
    const pW = fontRegular.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(pageLabel, {
      x: pageWidth - marginX - pW,
      y: fy - 2,
      size: 7.5,
      font: fontRegular,
      color: textMuted,
    });

    const phoneLine = sanitizeWinAnsi('Tel / WhatsApp: +243 803 615 543 • France: +33 7 69 86 09 13');
    const phW = fontRegular.widthOfTextAtSize(phoneLine, 7.3);
    p.drawText(phoneLine, {
      x: (pageWidth - phW) / 2,
      y: fy - 12,
      size: 7.3,
      font: fontRegular,
      color: textMuted,
    });
  });

  return pdfDoc.save();
}
