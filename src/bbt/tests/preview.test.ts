import nunjucks from 'nunjucks';
import { loopTemplate, PreviewRequests } from '../preview';

it('renders both entries using the actual clipboard snippet', () => {
  expect(
    nunjucks
      .renderString(loopTemplate('meta.list'), { meta: { list: ['A', 'B'] } })
      .trim()
      .split(/\s+/)
  ).toEqual(['A', 'B']);
});

it('ignores results after reselection or closing the view', async () => {
  const requests = new PreviewRequests();
  const delivered: string[] = [];
  const select = async (data: Promise<string>) => {
    const current = requests.begin();
    const value = await data;
    if (current()) delivered.push(value);
  };
  let finish: (data: string) => void;
  const old = select(
    new Promise((resolve) => {
      finish = resolve;
    })
  );
  await select(Promise.resolve('new'));
  finish('old');
  await old;
  const closing = select(Promise.resolve('closing'));
  requests.cancel();
  await closing;
  expect(delivered).toEqual(['new']);
});
