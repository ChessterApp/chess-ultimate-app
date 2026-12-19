'use client';

import { useId, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import CardBoard from './CardBoard';
import { CREST_MARKUP, CREST_VIEWBOX, HERO_GLYPHS, type HeroPiece } from './glyphs';
import type { CardState } from './progress';
import { PROVE_COUNT } from './prove';
import { LEVELS, type CardLang, type PatternCard as Card } from './types';
import styles from './pattern-cards.module.css';

function Code({ id }: { id: string }) {
  const [group, n] = id.split('·');
  return (
    <>
      {group}
      {n && <small>·{n}</small>}
    </>
  );
}

function Crest({ className }: { className: string }) {
  return <svg className={className} viewBox={CREST_VIEWBOX} aria-hidden dangerouslySetInnerHTML={{ __html: CREST_MARKUP }} />;
}

function Glyph({ piece, className }: { piece: HeroPiece; className: string }) {
  return (
    <svg className={className} viewBox="0 0 45 45" aria-hidden dangerouslySetInnerHTML={{ __html: HERO_GLYPHS[piece] ?? HERO_GLYPHS.king }} />
  );
}

/** Progress badge on the front; cards with a Prove-it spec also get `onProve`: puzzle tag + CTA on the back. */
export interface CardProve {
  state: CardState;
  onSeen: () => void;
  onProve?: () => void;
}

interface PatternCardProps {
  card: Card;
  lang: CardLang;
  prove?: CardProve;
  initialFlipped?: boolean;
}

/** One deck card: tap / click / Enter / Space flips it between front and back. */
export default function PatternCard({ card, lang, prove, initialFlipped = false }: PatternCardProps) {
  const t = useTranslations('patternCards');
  const [flipped, setFlipped] = useState(initialFlipped);
  const faceId = useId();
  const title = card.title[lang];
  const text = card.text[lang];
  const level = LEVELS.indexOf(card.level) + 1;
  const onProve = prove?.onProve;

  const flip = () => {
    if (!flipped) prove?.onSeen();
    setFlipped(!flipped);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    flip();
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={flipped}
      aria-label={`${title}, ${card.card_id}. ${flipped ? t('showingBack') : t('showingFront')}`}
      aria-describedby={`${faceId}-${flipped ? 'b' : 'f'}`}
      onClick={flip}
      onKeyDown={onKeyDown}
      className={styles.card}
      data-level={card.level}
      data-lang={lang}
      data-flipped={flipped}
      data-testid="pattern-card"
      data-card-id={card.card_id}
    >
      <div className={styles.inner}>
        <div id={`${faceId}-f`} className={`${styles.face} ${styles.front}`} aria-hidden={flipped}>
          <div className={styles.top}>
            <Crest className={styles.crest} />
            <div className={styles.code}><Code id={card.card_id} /></div>
          </div>
          {prove && (
            <div className={styles.proveMeta}>
              <span className={styles.stateBadge} data-state={prove.state} data-testid="card-state">
                {t(`prove.state.${prove.state}`)}
              </span>
              {onProve && <span className={styles.puzzleTag}>{t('prove.puzzlesTag', { count: PROVE_COUNT })}</span>}
            </div>
          )}
          <Glyph piece={card.board.hero} className={styles.hero} />
          <div className={styles.rule} />
          <div className={styles.title}>{title}</div>
          <div className={styles.foot}>
            <div className={styles.cat}>{text.category}</div>
            <div className={styles.crowns} aria-label={t(`levels.${card.level}`)} role="img">
              {LEVELS.map((l, i) => (
                <Glyph key={l} piece="king" className={i < level ? styles.crownOn : styles.crownOff} />
              ))}
            </div>
          </div>
        </div>

        <div id={`${faceId}-b`} className={`${styles.face} ${styles.back}`} aria-hidden={!flipped}>
          <div className={styles.hd}>
            <div className={styles.backTitle}>{title}</div>
            <span><Code id={card.card_id} /></span>
          </div>
          {card.fen ? (
            <div className={styles.board}>
              <CardBoard fen={card.fen} arrows={card.board.arrows} marks={card.board.marks} label={t('boardLabel', { title })} />
            </div>
          ) : (
            <div className={styles.quote} data-testid="card-quote">
              <Crest className={styles.quoteCrest} />
              <q>{text.quote}</q>
            </div>
          )}
          <div className={styles.idea}>{text.idea}</div>
          <p className={styles.body}>{text.body}</p>
          {text.list ? (
            <div>
              <div className={styles.lab}>{text.list_label}</div>
              <ul className={styles.rep}>
                {text.list.map(([move, name]) => (
                  <li key={move}><b>{move}</b><span>{name}</span></li>
                ))}
              </ul>
            </div>
          ) : (
            <div className={styles.tips}>
              {(text.tips ?? []).map(([label, items]) => (
                <div key={label}>
                  <div className={styles.lab}>{label}</div>
                  <ul>{items.map((x) => <li key={x}>{x}</li>)}</ul>
                </div>
              ))}
            </div>
          )}
          {onProve && (
            <div className={styles.proveCta}>
              <button
                type="button"
                tabIndex={flipped ? 0 : -1}
                className={styles.proveBtn}
                onClick={(e) => {
                  e.stopPropagation();
                  onProve();
                }}
                onKeyDown={(e) => e.stopPropagation()}
                data-testid="prove-cta"
              >
                {t('prove.cta')}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
