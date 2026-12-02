import { shareSections } from './resultTools';
import type { ResultReadout } from './resultTools';

const font = '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

function lines(context: CanvasRenderingContext2D, text: string, width: number) {
  const wrapped: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const character of Array.from(paragraph)) {
      if (line && context.measureText(line + character).width > width) {
        wrapped.push(line); line = character;
      } else line += character;
    }
    wrapped.push(line);
  }
  return wrapped;
}

export async function createShareCard(result: ResultReadout): Promise<Blob> {
  await document.fonts.ready;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw new Error('이미지를 만들 수 없어요. 요약 복사를 이용해 주세요.');
  context.font = `400 32px ${font}`;
  const sections = shareSections(result).map((section) => ({ ...section, lines: lines(context, section.text, 904) }));
  canvas.width = 1080;
  canvas.height = 310 + sections.reduce((height, section) => height + 92 + section.lines.length * 50, 0);
  // Resizing clears canvas state; restore the font for each drawing operation.
  context.fillStyle = '#f3f4f6'; context.fillRect(0, 0, canvas.width, canvas.height);
  context.fillStyle = '#fff'; context.beginPath(); context.roundRect(32, 32, 1016, canvas.height - 64, 32); context.fill();
  context.fillStyle = '#111'; context.fillRect(88, 54, 904, 6);
  context.textBaseline = 'top'; context.fillStyle = '#111'; context.font = `700 42px ${font}`;
  context.fillText('MediFact', 88, 88);
  context.fillStyle = '#5d6470'; context.font = `700 28px ${font}`;
  context.fillText(result.example ? '화면 예시 · 가상 자료 · 실제 분석 결과 아님' : '가족에게 전하는 요약', 88, 156);
  let top = 236;
  for (const section of sections) {
    context.fillStyle = '#616873'; context.font = `700 27px ${font}`;
    context.fillText(section.title, 88, top); top += 46;
    context.fillStyle = '#17191c'; context.font = `400 32px ${font}`;
    for (const line of section.lines) { context.fillText(line, 88, top); top += 50; }
    top += 46;
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('이미지를 만들지 못했어요. 다시 시도해 주세요.')), 'image/png'));
}

export function downloadCard(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url; link.download = 'medifact-example-summary.png';
  document.body.appendChild(link); link.click(); link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
