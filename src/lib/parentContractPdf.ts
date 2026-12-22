import fs from 'fs';
import path from 'path';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';

export const AUTHORITATIVE_CONTRACT_TEMPLATE_VERSION = 'v2026-actualisee';
export const AUTHORITATIVE_CONTRACT_TEMPLATE_NAME = 'LIEC_Contrat_Engagement_Version_Actualisee_Model';

export interface ParentContractPdfInput {
  contractRef: string;
  studentFullName: string;
  parentFullName: string;
  parentRelation: string;
  issueDate: string; // DD/MM/YYYY
  assetsDir?: string;
}

const OFFICIAL_FOOTER_LINES = [
  'LIEC - Lyon International Education Consulting',
  'Bld du 30 Juin, arrêt Sabena / Réf Centre Elite, C/ Gombe, Bâtiment AIHOM meubles de maison, 4e niveau ; V/ Kinshasa',
  'VAT number: FR39131632598 | SIREN: 131632598 | SIRET: 13163259800010',
  'contacts@liecconsulting.com • liecconsulting.com • Tel / WhatsApp: +243 803 615 543 • France: +33 7 69 86 09 13',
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

interface ArticleBlock {
  title: string;
  paragraphs: string[];
}

function buildContractArticles(studentFullName: string): ArticleBlock[] {
  return [
    {
      title: 'ARTICLE 1 - OBJET DU CONTRAT',
      paragraphs: [
        `Le présent contrat a pour objet de définir les conditions dans lesquelles LIEC accompagne, forme, conseille et oriente le Client dans le cadre du projet d'études de l'étudiant ${studentFullName} à destination de l'enseignement supérieur en France (programme LIEC - France Prépa et accompagnement vers les écoles partenaires).`,
        "Les prestations de LIEC portent sur le conseil académique, la préparation méthodologique et linguistique, l'orientation vers des établissements partenaires, le suivi administratif du dossier de candidature et l'accompagnement préparatoire à la mobilité étudiante.",
        "LIEC agit strictement en qualité de cabinet de conseil, de formation et d'accompagnement éducatif. LIEC ne vend pas de visa et ne se substitue en aucun cas aux autorités consulaires, universitaires ou administratives.",
      ],
    },
    {
      title: "ARTICLE 2 - NATURE DE L'OBLIGATION",
      paragraphs: [
        "LIEC est tenu à une obligation de moyens et non de résultat. La délivrance d'une admission définitive, d'une attestation de virement irrévocable (AVI), d'un logement ou d'un visa d'études relève de la compétence exclusive des établissements d'enseignement supérieur, des organismes partenaires et des autorités consulaires compétentes.",
      ],
    },
    {
      title: 'ARTICLE 3 - CONDITIONS FINANCIÈRES ET MODALITÉS DE PAIEMENT',
      paragraphs: [
        "3.1 Montant des honoraires : Les honoraires d'accompagnement LIEC sont fixés conformément à la grille tarifaire en vigueur communiquée au Client lors de l'inscription (forfait LIEC - France Prépa).",
        "3.2 Échéancier de paiement : Le règlement s'effectue en deux versements : un premier versement exigible à la validation de l'inscription, et un deuxième et dernier versement exigible au plus tard trente (30) jours calendaires après la validation du premier versement.",
        "3.3 Moyens de paiement : Les paiements sont effectués exclusivement sur les comptes bancaires officiels de LIEC (notamment Rawbank) avec remise du justificatif de versement portant les références de l'étudiant.",
        "3.4 Retard de paiement : Tout retard de paiement du solde au-delà de l'échéance convenue entraîne l'envoi de rappels automatisés (J+25 et J+45) et peut entraîner la suspension temporaire des prestations jusqu'à régularisation complète.",
        "3.5.1 Frais tiers exclus : Les honoraires LIEC n'incluent pas les frais de scolarité des écoles partenaires, les frais Campus France, les frais de visa, les billets d'avion, l'assurance, l'AVI ni les loyers.",
        "3.5.2 Politique de non-remboursement après démarrage : Les sommes versées au titre des prestations déjà engagées, des séances de préparation ou des démarches administratives initiées demeurent acquises à LIEC, sauf disposition légale impérative contraire.",
      ],
    },
    {
      title: 'ARTICLE 4 - OBLIGATIONS DE LIEC',
      paragraphs: [
        "LIEC s'engage à mettre en œuvre tous les moyens professionnels, pédagogiques et organisationnels raisonnables pour accompagner l'étudiant dans la préparation de son dossier académique, son orientation vers les écoles partenaires adaptées à son profil et le suivi des étapes clés de sa procédure.",
      ],
    },
    {
      title: "ARTICLE 5 - OBLIGATIONS DU CLIENT ET DE L'ÉTUDIANT",
      paragraphs: [
        "Le Client (Parent / Tuteur légal) et l'étudiant s'engagent à fournir des informations et documents strictement exacts, authentiques, complets et à jour dans les délais demandés par LIEC.",
        "L'étudiant s'engage à participer avec assiduité aux webinaires, sessions de préparation, entretiens de suivi et évaluations organisés par LIEC.",
      ],
    },
    {
      title: 'ARTICLE 6 - AUTHENTICITÉ DES DOCUMENTS ET LUTTE CONTRE LA FRAUDE',
      paragraphs: [
        "Toute production de document falsifié, altéré ou inexact (relevés de notes, diplômes, justificatifs financiers, pièces d'identité) entraîne la résiliation immédiate et de plein droit du présent contrat aux torts exclusifs du Client, sans remboursement des sommes versées, et sans préjudice des signalements requis auprès des établissements ou autorités concernés.",
      ],
    },
    {
      title: 'ARTICLE 7 - PROCÉDURE CAMPUS FRANCE ET VISA',
      paragraphs: [
        "LIEC accompagne l'étudiant dans la préparation méthodologique de son dossier et de son entretien Campus France ainsi que dans la constitution de son dossier de demande de visa. La décision finale d'octroi ou de refus de visa appartient souverainement aux autorités consulaires françaises.",
      ],
    },
    {
      title: 'ARTICLE 8 - ATTESTATION DE VIREMENT IRRÉVOCABLE (AVI) ET LOGEMENT',
      paragraphs: [
        "8.1 Orientation AVI : LIEC peut orienter le Client vers des partenaires spécialisés (tels que TrustAVI) pour la mise en place de l'attestation de virement irrévocable.",
        "8.2 Indépendance financière : Les fonds déposés au titre de l'AVI demeurent la propriété de l'étudiant / du garant et sont gérés selon les conditions contractuelles propres au prestataire AVI.",
        "8.3 Accompagnement logement : LIEC peut assister l'étudiant dans la recherche ou la réservation d'un logement étudiant auprès de résidences partenaires, sous réserve de disponibilité et de validation du dossier locatif.",
        "8.4 Responsabilité : LIEC ne saurait être tenu responsable des décisions, délais ou conditions propres aux organismes bancaires, prestataires AVI ou bailleurs tiers.",
      ],
    },
    {
      title: 'ARTICLE 9 - CONFIDENTIALITÉ ET PROTECTION DES DONNÉES PERSONNELLES',
      paragraphs: [
        "LIEC traite les données personnelles et pièces justificatives de l'étudiant et du Client de manière strictement confidentielle, aux seules fins d'exécution du présent contrat et de transmission aux établissements d'enseignement supérieur et partenaires nécessaires au projet d'études.",
        "Les documents sensibles sont conservés conformément à la politique de rétention sécurisée de LIEC et aux exigences légales applicables.",
      ],
    },
    {
      title: 'ARTICLE 10 - PROPRIÉTÉ INTELLECTUELLE',
      paragraphs: [
        "L'ensemble des supports pédagogiques, guides, méthodologies, webinaires et outils mis à disposition par LIEC demeure la propriété exclusive de LIEC. Toute reproduction, diffusion ou partage non autorisé à des tiers est strictement interdit.",
      ],
    },
    {
      title: 'ARTICLE 11 - DURÉE DU CONTRAT',
      paragraphs: [
        "Le présent contrat prend effet à compter de sa date de signature par le Parent / Tuteur légal et demeure en vigueur jusqu'à l'achèvement de la session académique visée ou la clôture du dossier de l'étudiant.",
      ],
    },
    {
      title: 'ARTICLE 12 - SUSPENSION ET RÉSILIATION',
      paragraphs: [
        "En cas de manquement grave d'une partie à ses obligations contractuelles (notamment défaut de paiement, fraude documentaire, absence répétée non justifiée ou comportement portant atteinte à la réputation de LIEC ou de ses partenaires), le contrat pourra être suspendu ou résilié de plein droit après notification écrite.",
      ],
    },
    {
      title: 'ARTICLE 13 - FORCE MAJEURE',
      paragraphs: [
        "Aucune des parties ne pourra être tenue responsable de l'inexécution ou du retard dans l'exécution de ses obligations résultant d'un cas de force majeure (catastrophe naturelle, crise sanitaire, fermeture administrative ou consulaire, conflit, interruption généralisée des services).",
      ],
    },
    {
      title: 'ARTICLE 14 - LIMITATION DE RESPONSABILITÉ',
      paragraphs: [
        "La responsabilité de LIEC, toutes causes confondues, ne saurait excéder le montant total des honoraires effectivement perçus par LIEC au titre du présent contrat. LIEC ne répond pas des dommages indirects.",
      ],
    },
    {
      title: 'ARTICLE 15 - COMMUNICATIONS ET PREUVE ÉLECTRONIQUE',
      paragraphs: [
        "Les échanges effectués par courrier électronique officiel, via l'espace LIEC Heav'n ou par écrit daté et signé font foi entre les parties pour le suivi de l'exécution du contrat.",
      ],
    },
    {
      title: 'ARTICLE 16 - DISPOSITIONS RELATIVES À LA SIGNATURE',
      paragraphs: [
        "16.1 Signataire unique côté Client : Le présent contrat engage le Parent ou Tuteur légal de l'étudiant, qui en est l'unique signataire requis côté Client. L'étudiant n'est pas signataire du présent contrat.",
        "16.2 Modalités de signature : Le contrat peut être signé électroniquement lorsque ce canal est activé, ou imprimé, signé de manière manuscrite avec la mention « Lu et approuvé, Bon pour accord », numérisé et retourné à LIEC.",
        "16.3 Valeur probante : Le contrat signé retourné et vérifié par LIEC est archivé de manière sécurisée dans le dossier de l'étudiant.",
      ],
    },
    {
      title: 'ARTICLE 17 - INTÉGRALITÉ ET MODIFICATION',
      paragraphs: [
        "Le présent contrat exprime l'intégralité des accords entre les parties relativement à son objet. Toute modification doit faire l'objet d'un avenant écrit et signé par les parties.",
      ],
    },
    {
      title: 'ARTICLE 18 - NULLITÉ PARTIELLE',
      paragraphs: [
        "Si l'une quelconque des stipulations du présent contrat était déclarée nulle ou inapplicable, les autres stipulations conserveraient toute leur force et leur portée.",
      ],
    },
    {
      title: 'ARTICLE 19 - DROIT APPLICABLE ET RÈGLEMENT DES LITIGES',
      paragraphs: [
        "Les parties s'engagent à rechercher une solution amiable à tout différend relatif à l'interprétation ou à l'exécution du présent contrat. À défaut d'accord amiable dans un délai de trente (30) jours, le litige sera soumis aux juridictions compétentes conformément au droit applicable.",
      ],
    },
    {
      title: 'ARTICLE 20 - ACCEPTATION ET ENTRÉE EN VIGUEUR',
      paragraphs: [
        "En apposant sa signature ci-dessous, le Parent / Tuteur légal reconnaît avoir pris connaissance de l'intégralité des vingt (20) articles du présent contrat d'engagement, en accepter sans réserve toutes les conditions et autoriser l'accompagnement de l'étudiant par LIEC.",
      ],
    },
  ];
}

export async function generateParentContractPdf(input: ParentContractPdfInput): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`LIEC Contrat d'Engagement - ${input.studentFullName}`);
  pdfDoc.setAuthor('LIEC - Lyon International Education Consulting');
  pdfDoc.setSubject(`Contrat d'engagement parent/tuteur (${input.contractRef})`);

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const assetsDir = input.assetsDir || path.join(process.cwd(), 'public', 'contracts');
  const logoPath = path.join(assetsDir, 'liec-logo.jpg');
  const sigPath = path.join(assetsDir, 'liec-dg-signature.png');
  const stampPath = path.join(assetsDir, 'liec-stamp.png');

  const logoImg = fs.existsSync(logoPath) ? await pdfDoc.embedJpg(fs.readFileSync(logoPath)) : null;
  const sigImg = fs.existsSync(sigPath) ? await pdfDoc.embedPng(fs.readFileSync(sigPath)) : null;
  const stampImg = fs.existsSync(stampPath) ? await pdfDoc.embedPng(fs.readFileSync(stampPath)) : null;

  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 48;
  const maxWidth = pageWidth - marginX * 2;
  const footerTopY = 66;
  const topStartY = pageHeight - 48;

  const navy = rgb(0.06, 0.16, 0.34);
  const teal = rgb(0.04, 0.45, 0.56);
  const textDark = rgb(0.12, 0.14, 0.18);
  const textMuted = rgb(0.38, 0.42, 0.48);
  const borderLight = rgb(0.82, 0.85, 0.9);
  const bgSoft = rgb(0.96, 0.97, 0.99);

  let page: PDFPage = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = topStartY;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < footerTopY + 18) {
      page = pdfDoc.addPage([pageWidth, pageHeight]);
      cursorY = topStartY;
    }
  };

  // --- PAGE 1 HEADER WITH OFFICIAL LIEC LOGO ---
  if (logoImg) {
    const logoH = 56;
    const logoW = (logoImg.width / logoImg.height) * logoH;
    page.drawImage(logoImg, {
      x: marginX,
      y: cursorY - logoH + 8,
      width: logoW,
      height: logoH,
    });
  }

  const headerTextX = logoImg ? marginX + 76 : marginX;
  page.drawText(sanitizeWinAnsi("CONTRAT D'ENGAGEMENT D'ACCOMPAGNEMENT ÉDUCATIF"), {
    x: headerTextX,
    y: cursorY - 8,
    size: 13.5,
    font: fontBold,
    color: navy,
  });
  page.drawText(sanitizeWinAnsi('LIEC - Lyon International Education Consulting (Version Actualisée)'), {
    x: headerTextX,
    y: cursorY - 24,
    size: 9.5,
    font: fontBold,
    color: teal,
  });
  page.drawText(sanitizeWinAnsi(`Référence contrat : ${input.contractRef}   |   Date d'émission : ${input.issueDate}`), {
    x: headerTextX,
    y: cursorY - 38,
    size: 8.5,
    font: fontRegular,
    color: textMuted,
  });

  cursorY -= 62;
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 1.2,
    color: navy,
  });
  cursorY -= 18;

  // --- PARTIES BLOCK ---
  page.drawText(sanitizeWinAnsi('ENTRE LES SOUSSIGNÉS :'), {
    x: marginX,
    y: cursorY,
    size: 10,
    font: fontBold,
    color: navy,
  });
  cursorY -= 14;

  const party1Lines = wrapText(
    "LIEC - Lyon International Education Consulting, cabinet de conseil, formation et accompagnement à la mobilité étudiante internationale, sis Bld du 30 Juin, arrêt Sabena / Réf Centre Elite, C/ Gombe, Bâtiment AIHOM meubles de maison, 4e niveau ; V/ Kinshasa (VAT: FR39131632598 | SIREN: 131632598 | SIRET: 13163259800010), représenté par son Directeur Général, M. Barthelemy MAPWABA NTORO, ci-après dénommé « LIEC » ou « Le Prestataire ».",
    fontRegular,
    9,
    maxWidth
  );
  for (const line of party1Lines) {
    page.drawText(line, { x: marginX, y: cursorY, size: 9, font: fontRegular, color: textDark });
    cursorY -= 12.5;
  }

  cursorY -= 4;
  page.drawText(sanitizeWinAnsi('ET :'), {
    x: marginX,
    y: cursorY,
    size: 10,
    font: fontBold,
    color: navy,
  });
  cursorY -= 14;

  const parentBoxH = 56;
  page.drawRectangle({
    x: marginX,
    y: cursorY - parentBoxH + 10,
    width: maxWidth,
    height: parentBoxH,
    color: bgSoft,
    borderColor: borderLight,
    borderWidth: 0.8,
  });

  page.drawText(
    sanitizeWinAnsi(`M./Mme ${input.parentFullName} agissant en qualité de ${input.parentRelation} de l'étudiant :`),
    { x: marginX + 10, y: cursorY - 6, size: 9.5, font: fontBold, color: textDark }
  );
  page.drawText(
    sanitizeWinAnsi(`Nom et prénom de l'étudiant : ${input.studentFullName}`),
    { x: marginX + 10, y: cursorY - 22, size: 9.5, font: fontRegular, color: textDark }
  );
  page.drawText(
    sanitizeWinAnsi('Ci-après dénommé « Le Client » (Parent / Tuteur légal - seul signataire requis).'),
    { x: marginX + 10, y: cursorY - 38, size: 8.5, font: fontItalic, color: textMuted }
  );
  cursorY -= parentBoxH + 10;

  // --- ARTICLES 1 TO 20 ---
  const articles = buildContractArticles(input.studentFullName);
  for (const article of articles) {
    ensureSpace(38);
    page.drawText(sanitizeWinAnsi(article.title), {
      x: marginX,
      y: cursorY,
      size: 9.8,
      font: fontBold,
      color: navy,
    });
    cursorY -= 13.5;

    for (const para of article.paragraphs) {
      const lines = wrapText(para, fontRegular, 9, maxWidth);
      ensureSpace(lines.length * 12.2 + 6);
      for (const line of lines) {
        page.drawText(line, { x: marginX, y: cursorY, size: 9, font: fontRegular, color: textDark });
        cursorY -= 12.2;
      }
      cursorY -= 4;
    }
    cursorY -= 4;
  }

  // --- SIGNATURES BLOCK (LIEC + PARENT/TUTOR ONLY — NO STUDENT SIGNATURE) ---
  ensureSpace(235);
  cursorY -= 6;
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 1,
    color: navy,
  });
  cursorY -= 16;

  page.drawText(sanitizeWinAnsi('SIGNATURES DES PARTIES'), {
    x: marginX,
    y: cursorY,
    size: 10.5,
    font: fontBold,
    color: navy,
  });
  cursorY -= 14;

  const colGap = 16;
  const colW = (maxWidth - colGap) / 2;
  const boxH = 185;
  const boxTopY = cursorY;
  const boxBottomY = boxTopY - boxH;

  // Left box: Pour LIEC - Le Prestataire
  page.drawRectangle({
    x: marginX,
    y: boxBottomY,
    width: colW,
    height: boxH,
    borderColor: borderLight,
    borderWidth: 0.9,
    color: rgb(1, 1, 1),
  });
  page.drawText(sanitizeWinAnsi('Pour LIEC - Le Prestataire'), {
    x: marginX + 10,
    y: boxTopY - 16,
    size: 9.5,
    font: fontBold,
    color: navy,
  });
  page.drawText(sanitizeWinAnsi('M. Barthelemy MAPWABA NTORO'), {
    x: marginX + 10,
    y: boxTopY - 30,
    size: 8.8,
    font: fontBold,
    color: textDark,
  });
  page.drawText(sanitizeWinAnsi('Directeur Général'), {
    x: marginX + 10,
    y: boxTopY - 42,
    size: 8.5,
    font: fontRegular,
    color: textMuted,
  });
  page.drawText(sanitizeWinAnsi(`Date d'émission du contrat : ${input.issueDate}`), {
    x: marginX + 10,
    y: boxTopY - 56,
    size: 8.3,
    font: fontRegular,
    color: textDark,
  });

  if (sigImg) {
    const sigW = 115;
    const sigH = (sigImg.height / sigImg.width) * sigW;
    page.drawImage(sigImg, {
      x: marginX + 12,
      y: boxBottomY + 26,
      width: sigW,
      height: Math.min(sigH, 58),
    });
  }
  if (stampImg) {
    const stampSize = 78;
    page.drawImage(stampImg, {
      x: marginX + colW - stampSize - 12,
      y: boxBottomY + 18,
      width: stampSize,
      height: stampSize,
    });
  }

  // Right box: POUR LE CLIENT - PARENT / TUTEUR LÉGAL (SEULE SIGNATURE REQUISE)
  const rightX = marginX + colW + colGap;
  page.drawRectangle({
    x: rightX,
    y: boxBottomY,
    width: colW,
    height: boxH,
    borderColor: navy,
    borderWidth: 1,
    color: bgSoft,
  });
  page.drawText(sanitizeWinAnsi('POUR LE CLIENT - PARENT / TUTEUR LÉGAL'), {
    x: rightX + 10,
    y: boxTopY - 16,
    size: 9.2,
    font: fontBold,
    color: navy,
  });
  page.drawText(sanitizeWinAnsi(`Nom et prénom : ${input.parentFullName}`), {
    x: rightX + 10,
    y: boxTopY - 32,
    size: 8.5,
    font: fontRegular,
    color: textDark,
  });
  page.drawText(sanitizeWinAnsi(`Qualité : ${input.parentRelation}`), {
    x: rightX + 10,
    y: boxTopY - 45,
    size: 8.5,
    font: fontRegular,
    color: textDark,
  });
  page.drawText(sanitizeWinAnsi(`Nom et prénom de l'étudiant : ${input.studentFullName}`), {
    x: rightX + 10,
    y: boxTopY - 58,
    size: 8.3,
    font: fontRegular,
    color: textDark,
  });
  page.drawText(sanitizeWinAnsi('Mention manuscrite : « Lu et approuvé, Bon pour accord »'), {
    x: rightX + 10,
    y: boxTopY - 76,
    size: 7.8,
    font: fontItalic,
    color: textMuted,
  });
  page.drawText(sanitizeWinAnsi('SIGNATURE DU PARENT / TUTEUR - SEULE SIGNATURE REQUISE'), {
    x: rightX + 10,
    y: boxBottomY + 34,
    size: 7.4,
    font: fontBold,
    color: teal,
  });
  page.drawText(sanitizeWinAnsi('Date de signature du parent : ____ / ____ / ________'), {
    x: rightX + 10,
    y: boxBottomY + 14,
    size: 8.2,
    font: fontRegular,
    color: textDark,
  });

  // --- OFFICIAL LIEC FOOTER + PAGE NUMBERS ON EVERY PAGE ---
  const pages = pdfDoc.getPages();
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: marginX, y: footerTopY - 2 },
      end: { x: pageWidth - marginX, y: footerTopY - 2 },
      thickness: 0.6,
      color: borderLight,
    });
    let fy = footerTopY - 13;
    OFFICIAL_FOOTER_LINES.forEach((line, lineIdx) => {
      p.drawText(sanitizeWinAnsi(line), {
        x: marginX,
        y: fy,
        size: lineIdx === 0 ? 7.6 : 7,
        font: lineIdx === 0 ? fontBold : fontRegular,
        color: lineIdx === 0 ? navy : textMuted,
      });
      fy -= 10;
    });
    const pageLabel = `Page ${idx + 1} / ${totalPages}`;
    const labelW = fontRegular.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(pageLabel, {
      x: pageWidth - marginX - labelW,
      y: footerTopY - 13,
      size: 7.5,
      font: fontBold,
      color: textMuted,
    });
  });

  return pdfDoc.save();
}
