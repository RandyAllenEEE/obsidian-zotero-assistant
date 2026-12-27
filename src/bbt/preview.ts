// Each mounted view owns its own sequence. An older result, including an
// error, must never replace a newer selection or a closed view.
export class PreviewRequests {
  private revision = 0;

  begin() {
    const id = ++this.revision;
    return () => id === this.revision;
  }

  cancel() {
    ++this.revision;
  }
}

export function loopTemplate(path: string) {
  return '{% for item in ' + path + ' %}\n{{ item }}\n{% endfor %}';
}
