import Link from "next/link";
import { Names } from "@/components/film/Names";
import { Act, Beat, Pinned } from "@/components/film/Pinned";
import { First, Still } from "@/components/film/Still";
import { Out } from "@/components/Out";
import { Proof } from "@/components/ProductShot";
import { ACTS, beside, PACE, story } from "@/lib/acts";
import { about, certificates, contact, credits, dvindex, enlab, profile, projects, type Caption, type Project } from "@/lib/portfolio";

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "Person",
  name: profile.name,
  jobTitle: profile.role,
  owns: { "@type": "Product", name: dvindex.title, url: dvindex.site, description: dvindex.line },
  email: `mailto:${profile.email}`,
  sameAs: [profile.github, profile.linkedin],
  alumniOf: { "@type": "CollegeOrUniversity", name: "Lovely Professional University" },
  knowsAbout: ["Software engineering", "Agentic AI engineering", "Data science", "Applied machine learning"],
};

type Row = { href: string; title: string; kind: string; line: string };
const row = ({ stage, title, kind, line }: Project): Row => ({ href: `#${stage}`, title, kind, line });
/** Their own product first and largest, then the job, then the other projects. */
const [big, ...small] = projects;
const main: readonly Row[] = [row(big), { href: "#enlab", title: enlab.title, kind: enlab.kind, line: enlab.line }];

function Rows({ list, className }: { list: readonly Row[]; className?: string }) {
  return (
    <ul className={className}>
      {list.map((item) => (
        <li key={item.href}>
          <a href={item.href}>
            <strong>{item.title}</strong> <em>{item.kind}</em>
            <span>{item.line}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** The case study first, then the real thing and whatever else can be looked at. */
function Links({ project, short = false }: { project: Project; short?: boolean }) {
  const { live, repository, screens, site, slug, title } = project;
  return (
    <>
      <Link className="go" href={`/work/${slug}`} aria-label={`Read the ${title} case study`}>
        Read the case study
      </Link>
      {site && !short ? <Out href={site}>Visit {title}</Out> : null}
      {short && screens[0]?.recording ? <Link href={`/work/${slug}#demo`}>Watch the demo</Link> : null}
      {live ? <Out href={live}>Try it live</Out> : null}
      {repository && !(live && short) ? <Out href={repository}>Code on GitHub</Out> : null}
    </>
  );
}

/** The headline is a poster line and doesn’t say whose it is. So the name stands out where the text gets to it. */
function Named({ text, name }: { text: string; name: string }) {
  const at = text.indexOf(name);
  return (
    <>
      {text.slice(0, at)}
      <strong>{name}</strong>
      {text.slice(at + name.length)}
    </>
  );
}

/** Right under the headline, like the prizes on a film poster. */
function Rank({ of: { place, url, when, where } }: { of: NonNullable<Project["ranking"]> }) {
  return (
    <p className="rank">
      <Out href={url}>
        <b>{place}</b>{" "}
        <span>
          <u>{where}</u>
          <span className="srOnly">, </span>
          <span className="whole">{when}</span>
        </span>
      </Out>
    </p>
  );
}

/** The first few courses are there to be read, the rest for whoever wants to know. */
const SHOWN = 3;

/** What the picture is saying, one line at a time, like the subtitles of a film. */
function Captions({ lines }: { lines: readonly Caption[] }) {
  return (
    <ul className="captions">
      {lines.map((line) => (
        <li data-words="caption" data-from={line.from} data-to={line.to} key={line.text}>
          {line.text}
        </li>
      ))}
    </ul>
  );
}

function Courses({ list }: { list: readonly (typeof certificates)[number][] }) {
  return (
    <ul className="courses">
      {list.map((course) => (
        <li key={course.url}>
          <Out href={course.url}>{course.title}</Out>
          <span>
            {course.issuer}, {course.date}
          </span>
        </li>
      ))}
    </ul>
  );
}

/**
 * One night, told from stop to stop. Each section is a place in the film (see `world/stages`), with the stops the page makes there
 * and the words that belong to it. Without the film the same markup is a page of stills.
 */
export default function HomePage() {
  return (
    <main className="home" id="main-content">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />

      <section className="scene sceneName" data-stage="name" aria-label="Introduction">
        <First />
        <Act {...ACTS.title} />
        <Pinned>
          <div className="title" data-words="title" data-to="0.09">
            <h1>{profile.name}</h1>
            <p>{profile.intro}</p>
            <p className="links">
              <a className="go" href="#work">
                See the work
              </a>
              <a href={profile.resume}>Resume (PDF)</a>
            </p>
          </div>
        </Pinned>
        <Act id="work" {...ACTS.work} />
        <Pinned>
          <div className="words workList" data-words="list" data-from="0.5">
            <h2>Work</h2>
            <Rows list={main} />
            <h3>Also built</h3>
            <Rows list={small.map(row)} className="small" />
          </div>
        </Pinned>
      </section>

      {projects.map((project) => (
        <section
          className={`scene project scene${project.stage[0].toUpperCase()}${project.stage.slice(1)}`}
          id={project.stage}
          data-stage={project.stage}
          data-part="work"
          key={project.slug}
          aria-label={project.title}
        >
          <Still id={project.stage} />
          <Names of={project} />
          <Act {...beside(project)} />
          <Pinned>
            <div className="words" data-words="words" data-to={PACE[project.stage]!.away}>
              <h2>{project.claim}</h2>
              {project.ranking ? <Rank of={project.ranking} /> : null}
              <p>
                <Named text={project.pitch} name={project.title} />
              </p>
              <p className="about">
                {project.kind}, {project.date.replace(/^Since/, "since")}
              </p>
              <p className="links">
                <Links project={project} />
              </p>
            </div>
          </Pinned>
          <Act {...story(project)} />
          {project.captions ? <Captions lines={project.captions} /> : null}
          <Pinned>
            <Proof shot={project.shot} ending={project.ending}>
              <Links project={project} short />
            </Proof>
          </Pinned>
        </section>
      ))}

      <section className="scene sceneStorm" data-stage="storm" data-part="about" aria-labelledby="about-title">
        <Still id="storm" />
        <Act id="about" {...ACTS.face} />
        <Captions lines={about.captions.storm} />
        <Pinned>
          <div className="words" data-words="face" data-from="0.24">
            <h2 id="about-title">{about.heading}</h2>
            <p>{about.body}</p>
          </div>
        </Pinned>
      </section>

      {/* out of the storm, up to a lit window, and through it */}
      <div className="scene sceneWindow" data-stage="window" data-part="about">
        <Still id="window" />
        <Act {...ACTS.window} />
        <Captions lines={about.captions.window} />
      </div>

      {/* every chapter is a wall of the room, where its name glows on the timber */}
      <section className="scene sceneRoom" data-stage="room" data-part="about" aria-label="Work, degree, courses and tools">
        <Still id="room" />
        <Beat as="div" id="enlab" keys={[[0, 0], [0.2, 2.4]]}>
          <div className="wall" data-words="wall">
            <h2 className="glows">{enlab.title}</h2>
            <p className="when">{enlab.role}</p>
            {enlab.body.map((text) => (
              <p key={text}>{text}</p>
            ))}
          </div>
        </Beat>
        <Beat as="div" id="education" keys={[[0.32, 0], [0.47, 2]]}>
          <div className="wall" data-words="wall">
            <h2 className="glows">Degree</h2>
            <p>{about.degree}</p>
            <h3>Courses</h3>
            <Courses list={certificates.slice(0, SHOWN)} />
            <details>
              <summary>{certificates.length - SHOWN} more courses</summary>
              <Courses list={certificates.slice(SHOWN)} />
            </details>
          </div>
        </Beat>
        <Beat as="div" className="low" id="tools" keys={[[0.6, 0], [0.76, 2]]}>
          <div className="wall tools" data-words="wall">
            <h2>Tools I use</h2>
            <p className="glows">{about.tools}</p>
            <p>{about.also}</p>
          </div>
        </Beat>
        <Beat as="div" keys={[[0.9, 0], [1, 0.7]]} passing />
      </section>

      <section className="scene sceneDawn" data-stage="dawn" data-part="contact" aria-labelledby="contact-title">
        <Still id="dawn" />
        <Act id="map" {...ACTS.above} />
        <Act id="contact" {...ACTS.contact} />
        <Pinned>
          {/* the places of the night, seen from above */}
          <nav className="places" aria-label="Back to a place">
            {projects.map(({ stage, title }) => (
              <a className="filmLabel" data-label={`dawn:${stage}`} href={`#${stage}`} key={stage}>
                <b>{title}</b>
              </a>
            ))}
            <a className="filmLabel" data-label="dawn:room" href="#about">
              <b>About me</b>
            </a>
          </nav>
          <div className="words" data-words="last" data-from="0.79">
            <h2 id="contact-title">{contact.heading}</h2>
            <p>{contact.body}</p>
            <a className="email" href={`mailto:${profile.email}`}>
              {profile.email}
            </a>
            <p className="links">
              <Out href={profile.linkedin}>LinkedIn</Out>
              <Out href={profile.github}>GitHub</Out>
              <a href={profile.resume}>Resume (PDF)</a>
            </p>
          </div>
          <footer className="credits" data-words="credits" data-from="0.83">
            <p>{credits.ridge}</p>
            <a href="#main-content">Back to the start</a>
          </footer>
        </Pinned>
      </section>
    </main>
  );
}
