import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";
import { Names } from "@/components/film/Names";
import { Act, Beat, Pinned } from "@/components/film/Pinned";
import { Still } from "@/components/film/Still";
import { Out } from "@/components/Out";
import { ProductShot } from "@/components/ProductShot";
import { Session } from "@/components/Session";
import { getProject, profile, projects, type Project, type Shot } from "@/lib/portfolio";
import { going } from "@/lib/acts";
import { WALKS, type Stretch } from "@/lib/walks";

type WorkPageProps = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return projects.map((project) => ({ slug: project.slug }));
}

export async function generateMetadata({ params }: WorkPageProps): Promise<Metadata> {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) return {};
  const images = [{ url: "/opengraph-image.jpg", width: 1200, height: 630, alt: `${profile.name}, ${profile.role.toLowerCase()}` }];
  return {
    title: project.title,
    description: project.summary,
    alternates: { canonical: `/work/${project.slug}` },
    openGraph: { title: project.title, description: project.summary, url: `/work/${project.slug}`, type: "article", images },
    twitter: { card: "summary_large_image", title: project.title, description: project.summary, images },
  };
}

/** The real thing, at the start and at the end. Where it can be opened, that comes first. After the results, whatever backs them up. */
function Links({ project, end = false }: { project: Project; end?: boolean }) {
  const { evidence, live, ranking, repository, screens, site, title } = project;
  const list = [
    site ? { href: site, text: `Visit ${title}` } : null,
    screens[0]?.recording && !end ? { href: "#demo", text: "Watch the demo" } : null,
    live ? { href: live, text: "Try it live" } : null,
    repository ? { href: repository, text: "Code on GitHub" } : null,
    ranking && end ? { href: ranking.url, text: "See the ranking" } : null,
    evidence && end ? { href: evidence, text: "See the evidence" } : null,
  ].filter((link) => link !== null);
  return (
    <p className="links">
      {list.map((link, i) =>
        link.href.startsWith("#") ? (
          <a href={link.href} key={link.href}>
            {link.text}
          </a>
        ) : (
          <Out className={i ? undefined : "go"} href={link.href} key={link.href}>
            {link.text}
          </Out>
        ),
      )}
    </p>
  );
}

/** Names that never break in the middle. */
function Listed({ names }: { names: readonly string[] }) {
  return names.map((name, i) => (
    <Fragment key={name}>
      {i ? ", " : null}
      <span className="whole">{name}</span>
    </Fragment>
  ));
}

/** A case study is one walk through its project's place. The last screen is the next place, and the next page starts there. */
export default async function WorkPage({ params }: WorkPageProps) {
  const { slug } = await params;
  const project = getProject(slug);
  if (!project) notFound();
  const walk = WALKS[project.stage], next = projects[(projects.indexOf(project) + 1) % projects.length], { results, run, steps } = project, built = 3 + steps.length, play = (t: Stretch) => ({ keys: going(project.stage, walk.pace, t) });
  // the camera does not move for these: it still shows what was read just before
  const [first, ...others] = project.screens, screen = (shot: Shot, at: number, view: number) => (
    <Beat as="div" className="showing" id={shot.recording ? "demo" : undefined} keys={[[at, 0]]} view={view} key={shot.src}>
      <ProductShot shot={shot} />
    </Beat>
  );

  return (
    <main id="main-content" data-chapter={project.title}>
      <article className="scene walk" data-stage={project.stage} data-part="work">
        <Still id={project.stage} opens />
        <Names of={project} />
        <Beat as="header" {...play(walk.title)}>
          <div className="chapter opening" data-words="opening">
            <h1>{project.title}</h1>
            <p>{project.summary}</p>
            <dl className="facts">
              <dt>My part</dt>
              <dd>{project.part}</dd>
              {project.origin ? (
                <>
                  <dt>Builds on</dt>
                  <dd>
                    <Out href={project.origin.url}>{project.origin.name}</Out>
                  </dd>
                </>
              ) : null}
              {project.data ? (
                <>
                  <dt>Data</dt>
                  <dd>
                    <Out href={project.data.url}>{project.data.name}</Out>
                  </dd>
                </>
              ) : null}
              <dt>When</dt>
              <dd>{project.date}</dd>
              {project.stack ? (
                <>
                  <dt>Built with</dt>
                  <dd>
                    <Listed names={project.stack} />
                  </dd>
                </>
              ) : null}
              {project.connects ? (
                <>
                  <dt>Databases</dt>
                  <dd>
                    <Listed names={project.connects} />
                  </dd>
                </>
              ) : null}
            </dl>
            <Links project={project} />
          </div>
        </Beat>

        <Beat id="problem" chapter="Problem" {...play(walk.problem)}>
          <div className="chapter" data-words="words">
            <h2>Problem</h2>
            <p className="lead">{project.problem.statement}</p>
            <p>{project.problem.detail}</p>
          </div>
        </Beat>

        <Beat id="solution" chapter="Solution" {...play(walk.solution)}>
          <div className="chapter" data-words="words">
            <h2>Solution</h2>
            <p className="lead">{project.solution.statement}</p>
            <p>{project.solution.detail}</p>
          </div>
        </Beat>

        {first ? screen(first, walk.solution[1], 2) : null}
        {run ? (
          <Beat id="run" keys={[[walk.solution[1], 0]]} view={2}>
            <div className="chapter" data-words="words">
              <h2>{run.title}</h2>
              <p className="lead">{run.statement}</p>
              <Session lines={run.session} />
              <p>{run.detail}</p>
            </div>
          </Beat>
        ) : null}

        <section id="how-it-works" data-chapter="How it works">
          <h2 className="chapter stepsTitle">How it works</h2>
          <ol className="steps">
            {steps.map((step, i) => (
              <Beat as="li" {...play(walk.steps[i])} key={step.title}>
                <div className="chapter" data-words="words">
                  <p className="kicker" aria-hidden="true">
                    How it works, step {i + 1} of {steps.length}
                  </p>
                  <h3>{step.title}</h3>
                  <p>{step.detail}</p>
                  {step.command ? <Session lines={step.reply ? [["typed", step.command], ["said", step.reply]] : [["typed", step.command]]} /> : null}
                  {step.otherwise ? <p className="otherwise">{step.otherwise}</p> : null}
                </div>
              </Beat>
            ))}
          </ol>
        </section>

        <Beat id="what-i-built" chapter="What I built" {...play(walk.built)}>
          <div className="chapter" data-words="words">
            <h2>What I built</h2>
            <ul className="built">
              {project.built.map((item) => (
                <li key={item.title}>
                  <h3>{item.title}</h3>
                  <p>{item.body}</p>
                </li>
              ))}
            </ul>
          </div>
        </Beat>

        {others.map((shot) => screen(shot, walk.built[1], built))}

        <Beat id="results" chapter="Results" {...play(walk.results)} view={built + 1}>
          <div className="chapter" data-words="words">
            <h2>Results</h2>
            <p className="lead">{results.statement}</p>
            {results.figures ? (
              <dl className="figures">
                {results.figures.map((figure) => (
                  <div key={figure.value}>
                    <dt>{figure.label}</dt>
                    <dd>{figure.value}</dd>
                  </div>
                ))}
              </dl>
            ) : null}
            <ul className="results">
              {results.list.map((result) => (
                <li key={result}>{result}</li>
              ))}
            </ul>
            <Links project={project} end />
          </div>
        </Beat>
      </article>

      <nav className="scene onward" id="next" aria-label="Next case study" data-stage={next.stage} data-part="work" data-chapter="Next">
        <Still id={next.stage} />
        <Act keys={[[0, 0]]} />
        <Pinned>
          <div className="chapter" data-words="words">
            <p className="kicker">Next on the walk</p>
            <h2>
              <Link href={`/work/${next.slug}`}>{next.title}</Link>
            </h2>
            <p>{next.line}.</p>
            <p className="links">
              <Link href="/#work">All work</Link>
              <a href={profile.resume}>Resume (PDF)</a>
            </p>
            <p className="write">
              Or write to me: <a href={`mailto:${profile.email}`}>{profile.email}</a>
            </p>
          </div>
        </Pinned>
      </nav>
    </main>
  );
}
