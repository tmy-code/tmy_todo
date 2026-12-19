import { describe, expect, it } from 'vitest';
import { parseTask, type ParseKind } from './task-parse.ts';

// A Wednesday, mid-afternoon.
const TODAY = '2026-12-16';
const NOW = '15:00';
const parse = (text: string, off: ParseKind[] = [], today = TODAY, now = NOW) => parseTask(text, today, now, new Set(off));
const slot = (date: string, time: string | null = null, durationMin = 60) => ({ date, time, durationMin });

describe('dates and times', () => {
  it.each([
    ['Appeler le garage demain 9h', 'Appeler le garage', slot('2026-12-17', '09:00')],
    ['Appeler le garage demain à 9h', 'Appeler le garage', slot('2026-12-17', '09:00')],
    ['Récupérer le colis aujourd’hui', 'Récupérer le colis', slot(TODAY)],
    ["Récupérer le colis aujourd'hui", 'Récupérer le colis', slot(TODAY)],
    ['Courir après-demain', 'Courir', slot('2026-12-18')],
    ['Cinéma ce soir', 'Cinéma', slot(TODAY, '19:00')],
    ['Café ce matin', 'Café', slot(TODAY, '09:00')],
    ['Sieste cet après-midi', 'Sieste', slot(TODAY, '14:00')],
    ['Courses demain matin', 'Courses', slot('2026-12-17', '09:00')],
    ['Dîner demain soir 8h', 'Dîner', slot('2026-12-17', '20:00')],
    ['Dîner demain soir à 20h30', 'Dîner', slot('2026-12-17', '20:30')],
    ['Déjeuner demain midi', 'Déjeuner', slot('2026-12-17', '12:00')],
    ['Dentiste lundi 14h30', 'Dentiste', slot('2026-12-21', '14:30')],
    ['Dentiste Lundi à 14:30', 'Dentiste', slot('2026-12-21', '14:30')],
    ['Réunion mercredi', 'Réunion', slot(TODAY)],
    ['Réunion mercredi prochain', 'Réunion', slot('2026-12-23')],
    ['Marché le samedi', 'Marché', slot('2026-12-19')],
    ['Ménage ce week-end', 'Ménage', slot('2026-12-19')],
    ['Payer la cantine le 24', 'Payer la cantine', slot('2026-12-24')],
    ['Payer la cantine le 10', 'Payer la cantine', slot('2027-01-10')],
    ['Payer la cantine le 1er', 'Payer la cantine', slot('2027-01-01')],
    ['Payer la cantine 24/12', 'Payer la cantine', slot('2026-12-24')],
    ['Payer la cantine le 24/12/2027', 'Payer la cantine', slot('2027-12-24')],
    ['Payer la cantine 3/1', 'Payer la cantine', slot('2027-01-03')],
    ['Payer la cantine 24 décembre', 'Payer la cantine', slot('2026-12-24')],
    ['Payer la cantine le 1er mars', 'Payer la cantine', slot('2027-03-01')],
    ['Payer la cantine 2 févr. à 10h', 'Payer la cantine', slot('2027-02-02', '10:00')],
    ['Ranger la cave dans 3 jours', 'Ranger la cave', slot('2026-12-19')],
    ['Ranger la cave dans deux semaines', 'Ranger la cave', slot('2026-12-30')],
    ['Ranger la cave dans un mois', 'Ranger la cave', slot('2027-01-16')],
    ['Ranger la cave semaine prochaine', 'Ranger la cave', slot('2026-12-21')],
    ['Ranger la cave la semaine prochaine', 'Ranger la cave', slot('2026-12-21')],
    ['Bilan le mois prochain', 'Bilan', slot('2027-01-01')],
    ['Appeler maman 18h', 'Appeler maman', slot(TODAY, '18:00')],
    ['Appeler maman 9h', 'Appeler maman', slot('2026-12-17', '09:00')],
    ['Fête minuit', 'Fête', slot('2026-12-17', '00:00')],
    ['demain appeler le garage à 9h', 'appeler le garage', slot('2026-12-17', '09:00')],
  ])('%s', (text, title, expected) => {
    const parsed = parse(text);
    expect(parsed.title).toBe(title);
    expect(parsed.slot).toEqual(expected);
  });

  it('crosses the end of the year and the month', () => {
    expect(parse('Rangement demain', [], '2026-12-31').slot).toEqual(slot('2027-01-01'));
    expect(parse('Facture le 31', [], '2027-02-10').slot).toEqual(slot('2027-03-31'));
    expect(parse('Facture dans 1 mois', [], '2027-01-31').slot).toEqual(slot('2027-02-28'));
    expect(parse('Anniversaire 29/02', [], '2027-03-01').slot).toEqual(slot('2028-02-29'));
  });

  it('reads a duration only with a time', () => {
    expect(parse('Dentiste lundi 14h30 pendant 45 min')).toMatchObject({ title: 'Dentiste', slot: slot('2026-12-21', '14:30', 45) });
    expect(parse('Sport demain 18h pendant 1h30').slot).toEqual(slot('2026-12-17', '18:00', 90));
    expect(parse('Sport demain 18h pendant 2 heures').slot).toEqual(slot('2026-12-17', '18:00', 120));
    expect(parse('Sport demain 18h pendant une heure et demie').slot).toEqual(slot('2026-12-17', '18:00', 90));
    expect(parse('Sport demain 18h pendant une demi-heure').slot).toEqual(slot('2026-12-17', '18:00', 30));
    expect(parse('Vacances demain pendant 2 h')).toMatchObject({ title: 'Vacances pendant 2 h', slot: slot('2026-12-17') });
  });
});

describe('leaves ordinary words alone', () => {
  it.each([
    'Acheter 24 œufs',
    'Lire le chapitre 12',
    'Réparer la lampe du salon',
    'Rappeler Jean-Marc',
    'Écrire à marc@example.com',
    'Ranger le mois dernier',
    'Commander pour 2 personnes',
    'Vérifier le 31/02',
    'Changer la pile 25h',
  ])('%s', (text) => {
    const parsed = parse(text);
    expect(parsed.title).toBe(text);
    expect(parsed.slot).toBeNull();
    expect(parsed.tokens).toEqual([]);
  });

  it('skips a word escaped with a backslash and drops the backslash', () => {
    expect(parse('Lire \\Dimanche matin demain')).toMatchObject({ title: 'Lire Dimanche matin', slot: slot('2026-12-17') });
    expect(parse('Livre \\demain')).toMatchObject({ title: 'Livre demain', slot: null });
  });

  it('keeps the first date when there are two', () => {
    expect(parse('Déplacer lundi à mardi')).toMatchObject({ title: 'Déplacer à mardi', slot: slot('2026-12-21') });
  });
});

describe('deadline, place, personal, claim', () => {
  it('reads a deadline apart from the planned date', () => {
    expect(parse('Déclaration d’impôts avant vendredi')).toMatchObject({ title: 'Déclaration d’impôts', dueDate: '2026-12-18', slot: null });
    expect(parse('Dossier demain 10h avant le 24')).toMatchObject({ title: 'Dossier', dueDate: '2026-12-24', slot: slot('2026-12-17', '10:00') });
    expect(parse('Dossier avant le 24/12').dueDate).toBe('2026-12-24');
    expect(parse('Dossier avant le 2 janvier').dueDate).toBe('2027-01-02');
  });

  it('reads a place, with underscores as spaces', () => {
    expect(parse('Rendre les livres @bibliothèque')).toMatchObject({ title: 'Rendre les livres', place: 'bibliothèque' });
    expect(parse('Colis @la_poste, vite')).toMatchObject({ title: 'Colis, vite', place: 'la poste' });
    expect(parse('Écrire à marc@example.com').place).toBe('');
  });

  it('reads #perso and !moi', () => {
    expect(parse('Cadeau #perso')).toMatchObject({ title: 'Cadeau', personal: true, claim: false });
    expect(parse('Sortir les poubelles !moi')).toMatchObject({ title: 'Sortir les poubelles', personal: false, claim: true });
    expect(parse('Cadeau #personnel').personal).toBe(false);
  });

  it('reads everything together, with positions in text order', () => {
    const text = 'Dentiste lundi 14h30 pendant 45 min @cabinet avant vendredi #perso !moi';
    const parsed = parse(text);
    expect(parsed).toMatchObject({
      title: 'Dentiste', slot: slot('2026-12-21', '14:30', 45), dueDate: '2026-12-18', place: 'cabinet', personal: true, claim: true,
    });
    expect(parsed.tokens.map((t) => [t.kind, text.slice(t.start, t.end)])).toEqual([
      ['when', 'lundi'], ['when', '14h30'], ['when', 'pendant 45 min'], ['place', '@cabinet'],
      ['due', 'avant vendredi'], ['personal', '#perso'], ['claim', '!moi'],
    ]);
  });

  it('leaves a dismissed kind in the title', () => {
    expect(parse('Lire Dimanche matin', ['when'])).toMatchObject({ title: 'Lire Dimanche matin', slot: null, tokens: [] });
    expect(parse('Colis @poste demain', ['place'])).toMatchObject({ title: 'Colis @poste', place: '', slot: slot('2026-12-17') });
  });
});
