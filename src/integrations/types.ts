/** A tool the platform sends each collected sale to. One file per tool in this folder: see README.md. */
export type Sale = {
  id: string; // ours; goes in the note so a document can be traced back
  day: string; // YYYY-MM-DD in the venue's time zone
  concept: string;
  grossCents: number; // VAT included
  vatPercent: number;
};

/** `key`: the key is not accepted. `refused`: the tool rejected the sale. `limit`: its quota. `no_answer`: it may or may not have arrived. */
export type Reason = 'key' | 'refused' | 'limit' | 'no_answer';

export class SendError extends Error {
  constructor(public reason: Reason, detail = '') {
    super(detail || reason);
  }
}

export type Integration = {
  id: string; // in the address and in the database: never change it
  name: string;
  logo: string; // a file in public/integrations
  keyHelp: string; // where the venue gets its key
  /** Throws SendError if the key does not work. */
  check(key: string): Promise<void>;
  /** Creates the document and returns its id in the tool. Throws SendError. */
  send(key: string, sale: Sale): Promise<string>;
};
