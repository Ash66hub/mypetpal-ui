/** A piece of a line of dialogue, with the script's `**bold**` and `*action*` marks resolved. */
export interface TextRun {
  text: string;
  style: 'plain' | 'strong' | 'action';
}

export function parseLine(line: string): TextRun[] {
  return line
    .split(/(\*\*[^*]+\*\*|\*[^*]+\*)/)
    .filter(part => part.length > 0)
    .map((part): TextRun => {
      if (part.startsWith('**')) {
        return { text: part.slice(2, -2), style: 'strong' };
      }
      if (part.startsWith('*')) {
        return { text: part.slice(1, -1), style: 'action' };
      }
      return { text: part, style: 'plain' };
    });
}
